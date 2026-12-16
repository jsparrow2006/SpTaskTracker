import { describe, expect, it } from 'vitest';
import { insertionIndex, moveItem } from './ordering.js';

describe('moveItem', () => {
  it('moves an item forward and backward', () => {
    expect(moveItem(['a', 'b', 'c', 'd'], 0, 2)).toEqual(['b', 'c', 'a', 'd']);
    expect(moveItem(['a', 'b', 'c', 'd'], 3, 1)).toEqual(['a', 'd', 'b', 'c']);
  });

  it('clamps out-of-range indexes', () => {
    expect(moveItem(['a', 'b'], -5, 99)).toEqual(['b', 'a']);
    expect(moveItem(['a', 'b'], 1, -1)).toEqual(['b', 'a']);
  });

  it('returns a copy for no-op moves and empty lists', () => {
    const items = ['a', 'b'];
    const same = moveItem(items, 1, 1);
    expect(same).toEqual(items);
    expect(same).not.toBe(items);
    expect(moveItem([], 0, 0)).toEqual([]);
  });

  it('does not mutate the input', () => {
    const items = ['a', 'b', 'c'];
    moveItem(items, 0, 2);
    expect(items).toEqual(['a', 'b', 'c']);
  });
});

describe('insertionIndex', () => {
  it('is stable for identical positions', () => {
    expect(insertionIndex(3, 1, 1)).toBe(1);
  });

  it('clamps to the list bounds', () => {
    expect(insertionIndex(0, 0, 0)).toBe(0);
    expect(insertionIndex(3, 0, 99)).toBe(2);
    expect(insertionIndex(3, 99, 0)).toBe(0);
  });
});
