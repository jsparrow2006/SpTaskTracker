import { randomUUID } from 'node:crypto';
import { mkdirSync, rmSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { config } from '../config/index.js';
import type { Db } from '../db/sqlite.js';
import { badRequest, conflict } from '../api/errors.js';

export type LogoMime = 'image/png' | 'image/jpeg' | 'image/webp' | 'image/svg+xml';

export interface StoredLogo {
  file: string;
  mime: LogoMime;
}

const EXTENSIONS: Record<LogoMime, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
};

function detectMime(buffer: Buffer): LogoMime | null {
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buffer.length >= 3 && buffer.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'image/jpeg';
  if (buffer.length >= 12 && buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
  const head = buffer.subarray(0, 512).toString('utf8').trimStart();
  if (head.startsWith('<?xml') || head.startsWith('<svg')) return 'image/svg+xml';
  return null;
}

/**
 * Санировать SVG без DOM-парсера: запрещаем DOCTYPE/ENTITY, комментарии с
 * script/event-атрибутов и внешние ссылки. Это не полноценный XML-парсер, но
 * для логотипа, который всегда рендерится через `<img>`, даёт жёсткий барьер.
 */
export function sanitizeSvg(input: string): string {
  if (/<\?xml[^>]*\?>/i.test(input)) input = input.replace(/<\?xml[^>]*\?>/gi, '');
  if (/<!DOCTYPE/i.test(input) || /<!ENTITY/i.test(input)) {
    throw badRequest('SVG с DOCTYPE/ENTITY запрещён');
  }
  let output = input
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject\s*>|<foreignObject[\s\S]*?\/>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/\s(?:href|src)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, (match) => (/^\s*(?:href|src)\s*=\s*["'](?:#|data:image\/(?:png|jpeg|webp);base64,)/i.test(match) ? match : ''))
    .replace(/javascript:/gi, '');

  if (!/<svg[\s>]/i.test(output)) throw badRequest('Некорректный SVG');
  if (/<script/i.test(output) || /<foreignObject/i.test(output) || /\son[a-z]+\s*=/i.test(output)) {
    throw badRequest('SVG содержит запрещённое активное содержимое');
  }
  return output;
}

export function ensureUploadDir(): void {
  mkdirSync(config.uploads.dir, { recursive: true });
}

export function saveLogo(projectId: string, buffer: Buffer): StoredLogo {
  const mime = detectMime(buffer);
  if (!mime) throw badRequest('Файл должен быть PNG, JPEG, WebP или SVG');
  if (buffer.length > config.uploads.maxBytes) throw badRequest('Логотип больше 2 МБ');

  ensureUploadDir();
  const content = mime === 'image/svg+xml' ? Buffer.from(sanitizeSvg(buffer.toString('utf8')), 'utf8') : buffer;
  const file = `${projectId}-${randomUUID()}.${EXTENSIONS[mime]}`;
  writeFileSync(join(config.uploads.dir, file), content);
  return { file, mime };
}

export function deleteLogoFile(file: string | null): void {
  if (!file) return;
  const path = join(config.uploads.dir, file);
  if (existsSync(path)) rmSync(path, { force: true });
}

export function readLogo(file: string): Buffer | null {
  const path = join(config.uploads.dir, file);
  return existsSync(path) ? readFileSync(path) : null;
}

export function logoHeaders(mime: LogoMime): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': mime,
    'Cache-Control': 'private, max-age=3600',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
  };
  if (mime === 'image/svg+xml') {
    headers['Content-Disposition'] = 'inline';
    headers['Cross-Origin-Resource-Policy'] = 'same-origin';
  }
  return headers;
}

export function readProjectLogo(db: Db, projectId: string): { file: string; mime: LogoMime } | null {
  const row = db.prepare('SELECT logo_file, logo_mime FROM projects WHERE id = ?').get(projectId) as
    | { logo_file: string | null; logo_mime: string | null }
    | undefined;
  if (!row?.logo_file || !row.logo_mime) return null;
  return { file: row.logo_file, mime: row.logo_mime as LogoMime };
}

export const logoConflict = conflict;
