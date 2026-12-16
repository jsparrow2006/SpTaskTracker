import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { config } from '../config/index.js';
import { badRequest } from '../api/errors.js';
import { sanitizeSvg } from './logoStorage.js';

/**
 * Хранилище вложений задач и документов: картинки для Markdown и любые
 * прикладываемые файлы (PDF, текст, архивы). MIME определяется по расширению
 * загруженного имени — заявленному Content-Type не доверяем; для SVG
 * применяется та же санитизация, что и для логотипов.
 */

const EXTENSION_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  pdf: 'application/pdf',
  txt: 'text/plain',
  md: 'text/markdown',
  zip: 'application/zip',
};

const IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/svg+xml']);

export interface StoredFile {
  id: string;
  filename: string;
  mime: string;
  size: number;
  storedName: string;
}

function mimeFor(filename: string): string | null {
  const ext = filename.split('.').pop()?.toLowerCase() ?? '';
  return EXTENSION_MIME[ext] ?? null;
}

export function isImageMime(mime: string): boolean {
  return IMAGE_MIMES.has(mime);
}

/**
 * Сохранить вложение на диск. Белый список расширений, лимит размера,
 * для SVG — санитизация активного содержимого.
 */
export function saveProjectFile(projectId: string, filename: string, buffer: Buffer): StoredFile {
  const safeName = filename.split(/[\\/]/).pop()?.trim() || 'file';
  const mime = mimeFor(safeName);
  if (!mime) throw badRequest('Тип файла не поддерживается: нужны PNG, JPEG, GIF, WebP, SVG, PDF, TXT, MD или ZIP');
  if (buffer.length === 0) throw badRequest('Пустой файл');
  if (buffer.length > config.uploads.maxFileBytes) {
    throw badRequest(`Файл больше ${Math.floor(config.uploads.maxFileBytes / (1024 * 1024))} МБ`);
  }

  const ext = safeName.includes('.') ? safeName.split('.').pop()!.toLowerCase() : 'bin';
  const id = randomUUID();
  const storedName = `${projectId}-${id}.${ext}`;
  const content = mime === 'image/svg+xml' ? Buffer.from(sanitizeSvg(buffer.toString('utf8')), 'utf8') : buffer;

  mkdirSync(config.uploads.dir, { recursive: true });
  writeFileSync(join(config.uploads.dir, storedName), content);

  return { id, filename: safeName, mime, size: content.length, storedName };
}

export function readFileAttachment(storedName: string): Buffer | null {
  // Имя формируется на сервере, но защита от path traversal не помешает.
  if (/[\\/]/.test(storedName)) return null;
  const path = join(config.uploads.dir, storedName);
  return existsSync(path) ? readFileSync(path) : null;
}

/** Заголовки отдачи: картинки — инлайн (для Markdown), остальное — скачивание. */
export function fileHeaders(mime: string, filename: string, inline: boolean): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': mime,
    'Cache-Control': 'private, max-age=3600',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
  };
  const disposition = inline ? 'inline' : 'attachment';
  headers['Content-Disposition'] = `${disposition}; filename*=UTF-8''${encodeURIComponent(filename)}`;
  if (mime === 'image/svg+xml') {
    headers['Cross-Origin-Resource-Policy'] = 'same-origin';
  }
  return headers;
}
