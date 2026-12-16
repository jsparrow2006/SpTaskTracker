import { describe, expect, it } from 'vitest';
import { formatTaskKey, normalizeProjectPrefix } from './projectPrefix.js';

describe('project prefix', () => {
  it('normalizes to uppercase and trims', () => {
    expect(normalizeProjectPrefix('  spt  ')).toBe('SPT');
    expect(normalizeProjectPrefix('ab1')).toBe('AB1');
  });

  it('rejects invalid prefixes', () => {
    expect(normalizeProjectPrefix('')).toBeNull();
    expect(normalizeProjectPrefix('A')).toBeNull();
    expect(normalizeProjectPrefix('1AB')).toBeNull();
    expect(normalizeProjectPrefix('A-B')).toBeNull();
    expect(normalizeProjectPrefix('TOOLONGPREFIX')).toBeNull();
    expect(normalizeProjectPrefix(42)).toBeNull();
  });

  it('formats the display key', () => {
    expect(formatTaskKey('SPT', 42)).toBe('SPT-42');
    expect(formatTaskKey('OLD', 7)).toBe('OLD-7');
    expect(formatTaskKey('NEW', 7)).toBe('NEW-7');
  });
});
