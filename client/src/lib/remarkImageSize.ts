import { splitTextWithSizes } from './md';

/**
 * Remark-плагин: размеры изображений вида `![alt](url =400x300)`.
 *
 * Стандартный парсер не понимает `=WxH` после URL (это не валидный title)
 * и оставляет такой синтаксис обычным текстом. Плагин находит такие картинки
 * в текстовых узлах и собирает из них настоящие image-узлы с `width`/`height`
 * (через `hProperties`) и позициями в исходнике — по позициям клик по картинке
 * в интерактивном превью находит её место в тексте для правки размера.
 */

interface MdPoint {
  line: number;
  column: number;
  offset: number;
}

interface MdNode {
  type: string;
  value?: string;
  url?: string;
  alt?: string;
  title?: string | null;
  children?: MdNode[];
  position?: { start: MdPoint; end: MdPoint };
  data?: Record<string, unknown>;
}

export function remarkImageSize(): (tree: unknown) => void {
  return (tree) => {
    walk(tree as MdNode);
  };
}

function walk(node: MdNode): void {
  if (!node.children) return;
  const next: MdNode[] = [];
  for (const child of node.children) {
    if (child.type === 'text' && typeof child.value === 'string' && child.position) {
      const parts = splitTextWithSizes(child.value, child.position.start.offset);
      for (const part of parts) {
        if (part.kind === 'text') {
          next.push({ type: 'text', value: part.value });
        } else {
          next.push({
            type: 'image',
            alt: part.alt,
            url: part.url,
            title: part.title,
            position: {
              start: { ...child.position.start, offset: part.start },
              end: { ...child.position.end, offset: part.end },
            },
            data: { hProperties: { width: part.width, height: part.height ?? undefined } },
          });
        }
      }
    } else {
      next.push(child);
      walk(child);
    }
  }
  node.children = next;
}
