import { describe, expect, it } from 'vitest';
import { remarkBreaks } from './remarkBreaks';

interface FakeNode {
  type: string;
  value?: string;
  children?: FakeNode[];
  [key: string]: unknown;
}

function transform(children: FakeNode[]): FakeNode[] {
  const tree: FakeNode = { type: 'root', children };
  remarkBreaks()(tree);
  return tree.children!;
}

describe('remarkBreaks', () => {
  it('turns soft newlines into hard breaks', () => {
    const children = transform([
      { type: 'paragraph', children: [{ type: 'text', value: 'строка один\nстрока два' }] },
    ]);
    expect(children[0]!.children).toEqual([
      { type: 'text', value: 'строка один' },
      { type: 'break' },
      { type: 'text', value: 'строка два' },
    ]);
  });

  it('splits every line of a multi-line text', () => {
    const children = transform([{ type: 'paragraph', children: [{ type: 'text', value: 'a\nb\n\nc' }] }]);
    expect(children[0]!.children).toEqual([
      { type: 'text', value: 'a' },
      { type: 'break' },
      { type: 'text', value: 'b' },
      { type: 'break' },
      { type: 'break' },
      { type: 'text', value: 'c' },
    ]);
  });

  it('keeps code values untouched', () => {
    const children = transform([
      { type: 'code', value: 'a\nb' },
      { type: 'paragraph', children: [{ type: 'inlineCode', value: 'x\ny' }] },
    ]);
    expect(children[0]!.value).toBe('a\nb');
    expect(children[1]!.children).toEqual([{ type: 'inlineCode', value: 'x\ny' }]);
  });

  it('leaves single-line texts and nested blocks alone', () => {
    const children = transform([
      { type: 'paragraph', children: [{ type: 'text', value: 'без переносов' }] },
      {
        type: 'blockquote',
        children: [{ type: 'paragraph', children: [{ type: 'text', value: 'вложенный\nперенос' }] }],
      },
    ]);
    expect(children[0]!.children).toEqual([{ type: 'text', value: 'без переносов' }]);
    expect(children[1]!.children![0]!.children).toEqual([
      { type: 'text', value: 'вложенный' },
      { type: 'break' },
      { type: 'text', value: 'перенос' },
    ]);
  });
});
