import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import ReactMarkdown from 'react-markdown';
import type { Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize';
import { remarkImageSize } from '../../lib/remarkImageSize';
import { remarkBreaks } from '../../lib/remarkBreaks';
import { applyImageSize, type Selection } from '../../lib/md';
import { toast } from '../../stores/toastStore';
import styles from './MarkdownView.module.scss';

/**
 * Общий рендер Markdown: GFM + санитайзер + переносы строк по Enter +
 * размеры картинок (`![alt](url =400x300)`). Используется в просмотре
 * документов, описании задачи, комментариях и в превью MarkdownEditor.
 *
 * Превью — только просмотр: клик по тексту ничего не делает (правка —
 * вкладка «Текст»). Интерактивность (`interactive` + `onChange`) относится
 * к картинкам: клик — рамка с угловыми ручками, тянем — масштабируем,
 * панель «Применить» / «Сбросить» записывает `=WxH` в исходник.
 */

interface MdViewProps {
  /** Markdown-исходник. */
  value: string;
  className?: string;
  /** Ресайз картинок за уголки прямо в превью (нужен `onChange`). */
  interactive?: boolean;
  /** Сохранение нового исходника после правки размера. */
  onChange?: (value: string) => void;
}

// --- Позиции узлов в исходнике ----------------------------------------------

interface MdNodeLike {
  position?: { start?: { offset?: number }; end?: { offset?: number } };
}

function rangeOf(node: unknown): Selection | null {
  const typed = node as MdNodeLike | undefined;
  const start = typed?.position?.start?.offset;
  const end = typed?.position?.end?.offset;
  return typeof start === 'number' && typeof end === 'number' ? { start, end } : null;
}

// --- Состояние интерактивного превью -----------------------------------------

interface SizingState extends Selection {
  /** Черновик размера в px — обновляется при перетаскивании уголков. */
  width: number;
  height: number;
}

interface MdInteractiveContextValue {
  value: string;
  onChange?: (value: string) => void;
  interactive: boolean;
  sizing: SizingState | null;
  setSizing: (state: SizingState | null) => void;
}

const MdInteractiveContext = createContext<MdInteractiveContextValue | null>(null);

// --- Картинки: drag-resize за уголки -----------------------------------------

type EditableProps = {
  node?: unknown;
  children?: ReactNode;
  [key: string]: unknown;
};

type Corner = 'nw' | 'ne' | 'sw' | 'se';

const CORNERS: Corner[] = ['nw', 'ne', 'sw', 'se'];
const MIN_WIDTH = 24;

function preventDefault(event: ReactMouseEvent | ReactPointerEvent): void {
  event.preventDefault();
}

function cssSize(value: unknown): string | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  const text = String(value);
  if (/^\d+%$/.test(text)) return text;
  if (/^\d+$/.test(text)) return `${text}px`;
  return text;
}

function MdImg(props: EditableProps): React.JSX.Element {
  const { node, width, height, alt, title, src, ...rest } = props;
  const ctx = useContext(MdInteractiveContext);
  const range = rangeOf(node);
  const imgRef = useRef<HTMLImageElement>(null);
  // Начало перетаскивания: стартовые точка и размер.
  const dragRef = useRef<{ x: number; y: number; width: number; height: number; corner: Corner } | null>(null);

  const cssW = cssSize(width);
  const cssH = cssSize(height);

  const img = (
    <img
      {...(rest as Record<string, never>)}
      ref={imgRef}
      src={src as string | undefined}
      alt={(alt as string) ?? ''}
      title={(title as string) ?? undefined}
      draggable={false}
      style={{ width: cssW, height: cssH ?? 'auto', maxWidth: '100%' }}
    />
  );

  if (!ctx?.interactive || !range || !ctx.onChange) return img;

  const sizing = ctx.sizing?.start === range.start && ctx.sizing?.end === range.end ? ctx.sizing : null;

  if (!sizing) {
    const onClick = (event: ReactMouseEvent<HTMLElement>): void => {
      event.stopPropagation();
      // Черновик — из отрисованного размера: тянем то, что видим.
      const rect = imgRef.current?.getBoundingClientRect();
      const w = Math.round(rect?.width || 0) || 300;
      const h = Math.round(rect?.height || 0) || 200;
      ctx.setSizing({ ...range, width: w, height: h });
    };
    return (
      <span className={styles.imgWrap} onClick={onClick}>
        {img}
      </span>
    );
  }

  const onPointerDown = (corner: Corner) => (event: ReactPointerEvent<HTMLElement>): void => {
    event.preventDefault();
    event.stopPropagation();
    // Захват указателя — тянуть можно и за пределами ручки; если браузер
    // его не дает (синтетические события), drag всё равно работает.
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      /* пусто */
    }
    dragRef.current = { x: event.clientX, y: event.clientY, width: sizing.width, height: sizing.height, corner };
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLElement>): void => {
    const drag = dragRef.current;
    if (!drag) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    // Пропорционально: диагональное движение уголка средним по осям.
    const sx = drag.corner.includes('e') ? 1 : -1;
    const sy = drag.corner.includes('s') ? 1 : -1;
    const delta = (sx * dx + sy * dy) / 2;
    const width = Math.max(MIN_WIDTH, Math.round(drag.width + delta));
    const height = Math.max(1, Math.round((width * drag.height) / drag.width));
    ctx.setSizing({ ...sizing, width, height });
  };

  const onPointerUp = (event: ReactPointerEvent<HTMLElement>): void => {
    dragRef.current = null;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      /* пусто */
    }
  };

  return (
    <span className={styles.imgWrap} onClick={(event) => event.stopPropagation()}>
      <span className={styles.frame}>
        <img
          {...(rest as Record<string, never>)}
          src={src as string | undefined}
          alt={(alt as string) ?? ''}
          title={(title as string) ?? undefined}
          draggable={false}
          style={{ width: `${sizing.width}px`, height: `${sizing.height}px`, maxWidth: '100%' }}
        />
        {CORNERS.map((corner) => (
          <span
            key={corner}
            className={`${styles.handle} ${styles[corner]}`}
            onPointerDown={onPointerDown(corner)}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
          />
        ))}
      </span>
      <SizePanel range={range} />
    </span>
  );
}

/** Панель под картинкой: текущий размер и две кнопки. */
function SizePanel({ range }: { range: Selection }): React.JSX.Element {
  const ctx = useContext(MdInteractiveContext)!;
  const sizing = ctx.sizing!;

  const apply = (): void => {
    const next = applyImageSize(ctx.value, range, {
      width: String(sizing.width),
      height: String(sizing.height),
    });
    if (next === null) {
      toast.error('Не удалось изменить размер картинки');
      return;
    }
    ctx.onChange?.(next);
    ctx.setSizing(null);
  };

  const reset = (): void => {
    const next = applyImageSize(ctx.value, range, null);
    if (next !== null) {
      ctx.onChange?.(next);
    }
    ctx.setSizing(null);
  };

  return (
    <span
      className={styles.sizePanel}
      contentEditable={false}
      onClick={(event) => event.stopPropagation()}
    >
      <span className={styles.sizeValue}>
        {sizing.width}×{sizing.height}
      </span>
      <button type="button" title="Записать размер в текст (=ШxВ)" onMouseDown={preventDefault} onClick={apply}>
        Применить
      </button>
      <button type="button" title="Убрать размер (натуральный)" onMouseDown={preventDefault} onClick={reset}>
        Сбросить
      </button>
    </span>
  );
}

// --- Рендер ------------------------------------------------------------------

// Картинки с размером `![alt](url =WxH)` парсер не понимает — их собирает
// remarkImageSize; width/height доходят до img через hProperties.
const baseAttributes = defaultSchema.attributes ?? {};
const sanitizeSchema = {
  ...defaultSchema,
  attributes: {
    ...baseAttributes,
    img: [...((baseAttributes.img ?? []) as string[]), 'width', 'height', 'title'],
  },
};

const COMPONENTS = { img: MdImg } as unknown as Components;

export function MarkdownView({ value, className, interactive = false, onChange }: MdViewProps): React.JSX.Element {
  const [sizing, setSizing] = useState<SizingState | null>(null);

  // Дерево парсится заново только при смене markdown: правки превью
  // (draft-состояние ресайза) идут через контекст и не трогают разбор.
  const markdown = useMemo(
    () => (
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkImageSize, remarkBreaks]}
        rehypePlugins={[[rehypeSanitize, sanitizeSchema]]}
        components={COMPONENTS}
      >
        {value}
      </ReactMarkdown>
    ),
    [value],
  );

  const ctx = useMemo<MdInteractiveContextValue>(
    () => ({ value, onChange, interactive, sizing, setSizing }),
    [value, onChange, interactive, sizing],
  );

  // Esc закрывает рамку размера без записи; клик мимо — тоже.
  useEffect(() => {
    if (!sizing) return;
    const onKeyDown = (event: globalThis.KeyboardEvent): void => {
      if (event.key === 'Escape') setSizing(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [sizing]);

  return (
    <MdInteractiveContext.Provider value={ctx}>
      <div
        className={className}
        onClick={() => {
          if (sizing) setSizing(null);
        }}
      >
        {markdown}
      </div>
    </MdInteractiveContext.Provider>
  );
}
