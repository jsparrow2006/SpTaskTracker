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
