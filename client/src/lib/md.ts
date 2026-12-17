/**
 * Применение Markdown-действий к выделению в textarea.
 *
 * Чистые функции над строкой + позиция каретки: DocsPage передаёт текущее
 * значение и выделение, получает новое значение и позиции для восстановления
 * каретки. Линейные действия (заголовки, списки, цитата) — с переключением:
 * если строка уже оформлена, разметка снимается.
 */

export interface Selection {
  start: number;
  end: number;
}

export interface MdResult {
  value: string;
  start: number;
  end: number;
}

export type MdAction =
  | { kind: 'wrap'; before: string; after: string; placeholder: string }
  | { kind: 'line'; prefix: string; placeholder: string }
  | { kind: 'block'; before: string; after: string; placeholder: string };

/** Кнопки панели форматирования. */
export const MD_ACTIONS = {
  h2: { kind: 'line', prefix: '## ', placeholder: 'Заголовок' },
  h3: { kind: 'line', prefix: '### ', placeholder: 'Подзаголовок' },
  bold: { kind: 'wrap', before: '**', after: '**', placeholder: 'жирный' },
  italic: { kind: 'wrap', before: '*', after: '*', placeholder: 'курсив' },
  inlineCode: { kind: 'wrap', before: '`', after: '`', placeholder: 'код' },
  codeBlock: { kind: 'block', before: '```\n', after: '\n```', placeholder: 'код' },
  ul: { kind: 'line', prefix: '- ', placeholder: 'пункт' },
  ol: { kind: 'line', prefix: '1. ', placeholder: 'пункт' },
  quote: { kind: 'line', prefix: '> ', placeholder: 'цитата' },
  link: { kind: 'wrap', before: '[', after: '](https://)', placeholder: 'текст ссылки' },
} satisfies Record<string, MdAction>;

export type MdActionName = keyof typeof MD_ACTIONS;

function lineBounds(value: string, offset: number): { start: number; end: number } {
  const start = value.lastIndexOf('\n', Math.max(0, offset - 1)) + 1;
  const nextBreak = value.indexOf('\n', offset);
  const end = nextBreak === -1 ? value.length : nextBreak;
  return { start, end };
}

function applyWrap(value: string, selection: Selection, action: Extract<MdAction, { kind: 'wrap' }>): MdResult {
  const { start, end } = selection;
  const selected = value.slice(start, end) || action.placeholder;
  const next = `${value.slice(0, start)}${action.before}${selected}${action.after}${value.slice(end)}`;
  const innerStart = start + action.before.length;
  return { value: next, start: innerStart, end: innerStart + selected.length };
}

function applyLine(value: string, selection: Selection, action: Extract<MdAction, { kind: 'line' }>): MdResult {
  const { start } = selection;
  const bounds = lineBounds(value, start);
  const line = value.slice(bounds.start, bounds.end);
  // Переключение: уже оформлено — снимаем, иначе ставим в начало строки.
  if (line.startsWith(action.prefix)) {
    const next = `${value.slice(0, bounds.start)}${line.slice(action.prefix.length)}${value.slice(bounds.end)}`;
    const caret = Math.max(bounds.start, start - action.prefix.length);
    return { value: next, start: caret, end: caret };
  }
  const next = `${value.slice(0, bounds.start)}${action.prefix}${line}${value.slice(bounds.end)}`;
  const caret = start + action.prefix.length;
  return { value: next, start: caret, end: caret + (selection.end - start) };
}

function applyBlock(value: string, selection: Selection, action: Extract<MdAction, { kind: 'block' }>): MdResult {
  const { start, end } = selection;
  const selected = value.slice(start, end) || action.placeholder;
  const needsLeadingBreak = start > 0 && value[start - 1] !== '\n';
  const before = needsLeadingBreak ? `\n${action.before}` : action.before;
  const next = `${value.slice(0, start)}${before}${selected}${action.after}${value.slice(end)}`;
  const innerStart = start + before.length;
  return { value: next, start: innerStart, end: innerStart + selected.length };
}

export function applyMdAction(value: string, selection: Selection, action: MdAction): MdResult {
  switch (action.kind) {
    case 'wrap':
      return applyWrap(value, selection, action);
    case 'line':
      return applyLine(value, selection, action);
    case 'block':
      return applyBlock(value, selection, action);
  }
}

// --- Размеры изображений ----------------------------------------------------
//
// Синтаксис: `![alt](url =Ширина)` или `![alt](url =ШиринаxВысота)`.
// Значение — число в пикселях (`400`) или проценты (`50%`); без высоты
// пропорции сохраняются. Стандартный парсер такую ссылку не понимает
// (после URL нужен title в кавычках) — плагин remarkImageSize собирает
// картинку из текстового узла, поэтому размер живёт в обычном Markdown.

/** Разобранный синтаксис картинки `![alt](url =WxH "title")`. */
export interface ImageSlice {
  alt: string;
  url: string;
  /** Ширина как в синтаксисе: `400` или `50%`; без размера — `null`. */
  width: string | null;
  height: string | null;
  title: string | null;
}

const IMAGE_SLICE_RE = /^!\[([^\]\n]*)\]\(\s*(\S+?)(?:\s+=(\d+%?)(?:x(\d+%?))?)?(?:\s+"([^"]*)")?\s*\)$/;

export function parseImageSlice(slice: string): ImageSlice | null {
  const match = slice.match(IMAGE_SLICE_RE);
  if (!match) return null;
  return {
    alt: match[1] ?? '',
    url: match[2] ?? '',
    width: match[3] ?? null,
    height: match[4] ?? null,
    title: match[5] ?? null,
  };
}

export function formatImageSlice(image: ImageSlice): string {
  const size = image.width ? ` =${image.width}${image.height ? `x${image.height}` : ''}` : '';
  const title = image.title ? ` "${image.title}"` : '';
  return `![${image.alt}](${image.url}${size}${title})`;
}

/**
 * Установить (`size`) или убрать (`null`) размер картинки в исходнике:
 * диапазон должен указывать на синтаксис `![...](...)`. Возвращает новое
 * значение или `null`, если диапазон — не картинка (править нечего).
 */
export function applyImageSize(
  value: string,
  range: Selection,
  size: { width: string; height: string | null } | null,
): string | null {
  const slice = value.slice(range.start, range.end);
  const parsed = parseImageSlice(slice);
  if (!parsed) return null;
  const next = formatImageSlice({ ...parsed, width: size?.width ?? null, height: size?.height ?? null });
  return `${value.slice(0, range.start)}${next}${value.slice(range.end)}`;
}

/** Кусок текста между картинками. */
export interface MdTextPart {
  kind: 'text';
  value: string;
  start: number;
  end: number;
}

/** Картинка с размером, найденная в текстовом узле. */
export interface MdImagePart extends ImageSlice {
  kind: 'image';
  start: number;
  end: number;
}

export type MdPart = MdTextPart | MdImagePart;

// Только картинки с размером: обычные `![alt](url)` парсер собирает сам,
// трогать их не нужно. Координаты — абсолютные (base — смещение текста).
const IMAGE_WITH_SIZE_RE = /!\[([^\]\n]*)\]\(\s*(\S+?)\s+=(\d+%?)(?:x(\d+%?))?(?:\s+"([^"]*)")?\s*\)/g;

export function splitTextWithSizes(text: string, base = 0): MdPart[] {
  const parts: MdPart[] = [];
  let last = 0;
  for (const match of text.matchAll(IMAGE_WITH_SIZE_RE)) {
    const at = match.index ?? 0;
    if (at > last) {
      parts.push({ kind: 'text', value: text.slice(last, at), start: base + last, end: base + at });
    }
    parts.push({
      kind: 'image',
      alt: match[1] ?? '',
      url: match[2] ?? '',
      width: match[3] ?? null,
      height: match[4] ?? null,
      title: match[5] ?? null,
      start: base + at,
      end: base + at + match[0].length,
    });
    last = at + match[0].length;
  }
  if (last < text.length) {
    parts.push({ kind: 'text', value: text.slice(last), start: base + last, end: base + text.length });
  }
  return parts;
}
