import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { config } from '../config/index.js';

/**
 * Хэширование паролей встроенным scrypt из `node:crypto`.
 *
 * Выбран вместо bcrypt/argon2 намеренно: memory-hard, не нужно собирать
 * нативный модуль, а параметры хранятся в каждом хэше и их можно поднять позже,
 * не инвалидируя существующих пользователей.
 *
 * Формат (одна строка, разделитель `$`):
 *   scrypt$<N>$<r>$<p>$<saltHex>$<derivedHex>
 */

const SALT_BYTES = 16;

export interface ScryptParams {
  N: number;
  r: number;
  p: number;
}

/**
 * `crypto.scrypt` колбэковый и перегруженный (`options` необязателен), поэтому
 * `util.promisify` разрешает не тот оверлоード. Оборачиваем вручную.
 */
function runScrypt(
  password: string,
  salt: Buffer,
  keyLength: number,
  params: ScryptParams,
): Promise<Buffer> {
  // scrypt требует ~128 * N * r байт; даём запас над дефолтным лимитом 32 MiB.
  const maxmem = 128 * params.N * params.r * 2;

  return new Promise((resolve, reject) => {
    scrypt(password, salt, keyLength, { ...params, maxmem }, (error, derived) => {
      if (error) reject(error);
      else resolve(derived);
    });
  });
}

export async function hashPassword(password: string): Promise<string> {
  const { N, r, p, keyLength } = config.auth.scrypt;
  const salt = randomBytes(SALT_BYTES);
  const derived = await runScrypt(password, salt, keyLength, { N, r, p });
  return ['scrypt', N, r, p, salt.toString('hex'), derived.toString('hex')].join('$');
}

/**
 * Проверка в постоянное время. Возвращает `false` на повреждённых хэшах, а не
 * бросает — битая строка в БД никогда не даст 500 на входе.
 */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split('$');
  if (parts.length !== 6) return false;

  const [scheme, rawN, rawR, rawP, saltHex, hashHex] = parts;
  if (scheme !== 'scrypt') return false;

  const N = Number(rawN);
  const r = Number(rawR);
  const p = Number(rawP);
  if (!Number.isInteger(N) || !Number.isInteger(r) || !Number.isInteger(p)) return false;
  if (N <= 1 || r <= 0 || p <= 0) return false;

  let salt: Buffer;
  let expected: Buffer;
  try {
    salt = Buffer.from(saltHex ?? '', 'hex');
    expected = Buffer.from(hashHex ?? '', 'hex');
  } catch {
    return false;
  }
  if (salt.length === 0 || expected.length === 0) return false;

  const derived = await runScrypt(password, salt, expected.length, { N, r, p });
  if (derived.length !== expected.length) return false;
  return timingSafeEqual(derived, expected);
}
