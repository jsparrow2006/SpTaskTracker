/**
 * Bootstrap первого пользователя (или администратора в закрытой системе).
 *
 * Публичной регистрации нет, поэтому единственный способ завести первый
 * аккаунт — этот CLI:
 *
 *   npm run create-user -w server -- --email a@example.com --username alice --password '...'
 *
 * В production (после `npm run build`):
 *   node server/dist/cli/createUser.js --email ... --username ... --password ...
 */

import { config } from '../config/index.js';
import { hashPassword } from '../auth/password.js';
import { openDatabase } from '../db/sqlite.js';
import { UserRepository } from '../db/users.js';

interface Args {
  email?: string;
  username?: string;
  password?: string;
}

function parseArgs(argv: readonly string[]): Args {
  const args: Args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    const value = argv[i + 1];
    if (key === undefined || value === undefined) continue;
    if (key === '--email') args.email = value;
    if (key === '--username') args.username = value;
    if (key === '--password') args.password = value;
    i += 1;
  }
  return args;
}

function usage(): never {
  console.error(
    'Использование: create-user --email <email> --username <username> --password <password>',
  );
  process.exit(1);
}

async function main(): Promise<void> {
  const { email, username, password } = parseArgs(process.argv.slice(2));
  if (!email || !username || !password) usage();

  const normalizedEmail = email.trim().toLowerCase();
  const normalizedUsername = username.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
    console.error('Некорректный email');
    process.exit(1);
  }
  if (!/^[A-Za-z0-9._-]{3,24}$/.test(normalizedUsername)) {
    console.error('Имя пользователя: 3–24 символа, буквы, цифры, точки, дефис и подчёркивание');
    process.exit(1);
  }
  if (password.length < config.auth.passwordMinLength) {
    console.error(`Пароль — минимум ${config.auth.passwordMinLength} символов`);
    process.exit(1);
  }

  const db = openDatabase(config.db.path);
  try {
    const users = new UserRepository(db);
    if (users.findByEmail(normalizedEmail) || users.findByUsername(normalizedUsername)) {
      console.error('Пользователь с таким email или именем уже существует');
      process.exit(1);
    }

    const passwordHash = await hashPassword(password);
    const user = users.create({
      email: normalizedEmail,
      username: normalizedUsername,
      passwordHash,
    });
    console.log(`Создан пользователь ${user.username} <${user.email}> (${user.id})`);
    console.log(`БД: ${config.db.path}`);
  } finally {
    db.close();
  }
}

main().catch((error) => {
  console.error('fatal:', error);
  process.exit(1);
});
