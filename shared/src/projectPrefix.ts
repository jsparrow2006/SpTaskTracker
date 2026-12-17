/**
 * Префикс проекта и отображаемый ключ задачи `{PREFIX}-{NUMBER}`.
 *
 * Префикс хранится в проекте и используется только для отображения: смена
 * префикса не меняет `number`, UUID, позиции, связи и URL задач — только текст
 * перед номером.
 */

export const PREFIX_MIN_LENGTH = 2;
export const PREFIX_MAX_LENGTH = 10;
export const PREFIX_PATTERN = /^[A-Z][A-Z0-9]{1,9}$/;

/**
 * Нормализация к верхнему регистру и валидация.
 *
 * Возвращает нормализованное значение или `null`, если префикс некорректен.
 */
export function normalizeProjectPrefix(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const value = raw.trim().toUpperCase();
  if (value.length < PREFIX_MIN_LENGTH || value.length > PREFIX_MAX_LENGTH) return null;
  if (!PREFIX_PATTERN.test(value)) return null;
  return value;
}

/** Сообщение об ошибке для UI/API. */
export const PREFIX_ERROR =
  `Префикс: ${PREFIX_MIN_LENGTH}–${PREFIX_MAX_LENGTH} символов, буквы и цифры, ` +
  'начинается с буквы, только заглавные (например, SPT)';

/** Отображаемый ключ задачи. Номер — положительное целое. */
export function formatTaskKey(prefix: string, number: number): string {
  return `${prefix}-${number}`;
}

/**
 * Отображаемый ключ документации `{DOC_PREFIX}-{NUMBER}`.
 *
 * Как и у задач: номер выдаётся при создании и не меняется, префикс хранится
 * в проекте и влияет только на отображение.
 */
export function formatDocKey(docsPrefix: string, number: number): string {
  return `${docsPrefix}-${number}`;
}
