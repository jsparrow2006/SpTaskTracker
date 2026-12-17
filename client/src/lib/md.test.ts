import { describe, expect, it } from 'vitest';
import { applyImageSize, formatImageSlice, parseImageSlice, splitTextWithSizes } from './md';

describe('image size syntax', () => {
  it('parses image slices with and without size', () => {
    expect(parseImageSlice('![alt](/f/a.png =400x300)')).toEqual({
      alt: 'alt',
      url: '/f/a.png',
      width: '400',
      height: '300',
      title: null,
    });
    expect(parseImageSlice('![pic](/f/a.png =50%)')).toEqual({
      alt: 'pic',
      url: '/f/a.png',
      width: '50%',
      height: null,
      title: null,
    });
    expect(parseImageSlice('![alt](/f/a.png "подпись")')).toEqual({
      alt: 'alt',
      url: '/f/a.png',
      width: null,
      height: null,
      title: 'подпись',
    });
    expect(parseImageSlice('обычный текст')).toBeNull();
  });

  it('round-trips format through parse', () => {
    const image = { alt: 'a b', url: '/f/x.png', width: '200', height: null, title: 't' };
    expect(parseImageSlice(formatImageSlice(image))).toEqual(image);
  });

  it('sets and removes size in the source', () => {
    const source = 'до\n![alt](/f/a.png)\nпосле';
    const range = { start: source.indexOf('!['), end: source.indexOf(')') + 1 };

    const sized = applyImageSize(source, range, { width: '400', height: '300' });
    expect(sized).toContain('![alt](/f/a.png =400x300)');
    expect(sized).toContain('до\n');
    expect(sized).toContain('\nпосле');

    // Диапазон картинки после вставки размера длиннее — пересчитываем.
    const sizedRange = { start: range.start, end: range.end + ' =400x300'.length };
    const clean = applyImageSize(sized!, sizedRange, null);
    expect(clean).toBe(source);
  });

  it('refuses to touch non-image ranges', () => {
    expect(applyImageSize('просто текст', { start: 0, end: 11 }, { width: '10', height: null })).toBeNull();
  });

  it('splits text around sized images with absolute offsets', () => {
    const text = 'x ![a](/f/a.png =10) y ![b](/f/b.png =20x5) z';
    const parts = splitTextWithSizes(text, 100);
    expect(parts.map((part) => part.kind)).toEqual(['text', 'image', 'text', 'image', 'text']);

    const images = parts.filter((part) => part.kind === 'image');
    expect(images.map((part) => part.start)).toEqual([102, 123]);
    expect(text.slice(images[0]!.start - 100, images[0]!.end - 100)).toBe('![a](/f/a.png =10)');
    expect(text.slice(images[1]!.start - 100, images[1]!.end - 100)).toBe('![b](/f/b.png =20x5)');

    // Склеивание текстовых кусков возвращает исходную строку.
    expect(parts.map((part) => text.slice(part.start - 100, part.end - 100)).join('')).toBe(text);
  });

  it('leaves images without size alone', () => {
    expect(splitTextWithSizes('![a](/f/a.png)', 0)).toEqual([
      { kind: 'text', value: '![a](/f/a.png)', start: 0, end: 14 },
    ]);
  });
});
