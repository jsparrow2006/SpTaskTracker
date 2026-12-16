/**
 * Перестановка элементов в упорядоченном списке (колонки, типы, карточки в
 * колонке). Чистые функции без зависимостей — используются сервером и клиентом.
 */

/**
 * Возвращает новый массив с элементом `from`, вставленным на позицию `to`.
 *
 * Индексы вне диапазона отбрасываются к ближайшей границе; `from === to`
 * возвращает копию исходного массива.
 */
export function moveItem<T>(items: readonly T[], from: number, to: number): T[] {
  const next = [...items];
  if (next.length === 0) return next;

  const clamp = (value: number): number => Math.max(0, Math.min(next.length - 1, value));
  const source = clamp(from);
  const target = clamp(to);
  if (source === target) return next;

  const [item] = next.splice(source, 1);
  if (item === undefined) return next;
  next.splice(target, 0, item);
  return next;
}

/**
 * Индекс вставки для `moveItem` при перетаскивании: позиция, на которую должен
 * встать переносимый элемент с учётом того, что он уже удалён из списка.
 */
export function insertionIndex(count: number, from: number, to: number): number {
  if (count <= 0) return 0;
  const clamp = (value: number): number => Math.max(0, Math.min(count - 1, value));
  const source = clamp(from);
  const target = clamp(to);
  return source < target ? target : target;
}
