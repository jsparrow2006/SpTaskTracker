/**
 * Переносы строк по одному Enter.
 *
 * CommonMark считает одиночный перевод строки «мягким»: он рендерится
 * пробелом, и строки в абзаце слипаются. Плагин превращает `\n` внутри
 * текстовых узлов в жёсткие переносы (`<br/>`) — как ожидают от текстового
 * поля, где Enter = новая строка. Код (`code`/`inlineCode`) не трогаем:
 * там переводы — часть значения.
 *
 * Запускать после remarkImageSize: тот работает по позициям текстовых узлов
 * в исходнике, а этот их дробит (позиции новым узлам уже не нужны).
 */

interface MdNode {
  type: string;
  value?: string;
  children?: MdNode[];
  position?: { start: { offset: number }; end: { offset: number } };
  data?: Record<string, unknown>;
}

export function remarkBreaks(): (tree: unknown) => void {
  return (tree) => {
    walk(tree as MdNode);
  };
}

function walk(node: MdNode): void {
  if (!node.children) return;
  const next: MdNode[] = [];
  for (const child of node.children) {
    if (child.type === 'text' && typeof child.value === 'string' && child.value.includes('\n')) {
      const lines = child.value.split('\n');
      for (const [index, line] of lines.entries()) {
        if (index > 0) next.push({ type: 'break' });
        if (line.length > 0) next.push({ type: 'text', value: line });
      }
    } else {
      next.push(child);
      walk(child);
    }
  }
  node.children = next;
}
