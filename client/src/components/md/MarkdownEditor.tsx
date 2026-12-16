import { useRef, useState, type KeyboardEvent } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeSanitize from 'rehype-sanitize';
import { MD_ACTIONS, applyMdAction, type MdActionName } from '../../lib/md';
import styles from './MarkdownEditor.module.scss';

interface MarkdownEditorProps {
  value: string;
  onChange: (value: string) => void;
  rows?: number;
  placeholder?: string;
  autoFocus?: boolean;
}

const TOOLBAR: Array<{ name: MdActionName; label: string; title: string }> = [
  { name: 'h2', label: 'H2', title: 'Заголовок' },
  { name: 'h3', label: 'H3', title: 'Подзаголовок' },
  { name: 'bold', label: 'B', title: 'Жирный' },
  { name: 'italic', label: 'I', title: 'Курсив' },
  { name: 'inlineCode', label: '</>', title: 'Код в строке' },
  { name: 'codeBlock', label: '{ }', title: 'Блок кода' },
  { name: 'ul', label: '•', title: 'Маркированный список' },
  { name: 'ol', label: '1.', title: 'Нумерованный список' },
  { name: 'quote', label: '❝', title: 'Цитата' },
  { name: 'link', label: '🔗', title: 'Ссылка' },
];

/**
 * Markdown-редактор с панелью форматирования и переключателем
 * «Редактировать / Превью». Используется в задачах и документах,
 * чтобы редактор выглядел одинаково везде.
 */
export function MarkdownEditor({
  value,
  onChange,
  rows = 12,
  placeholder = 'Текст в Markdown…',
  autoFocus = false,
}: MarkdownEditorProps): React.JSX.Element {
  const [preview, setPreview] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  /** Панель форматирования: применяет действие к выделению textarea. */
  const runAction = (name: MdActionName): void => {
    const el = textareaRef.current;
    if (!el) return;
    const result = applyMdAction(value, { start: el.selectionStart, end: el.selectionEnd }, MD_ACTIONS[name]);
    onChange(result.value);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(result.start, result.end);
    });
  };

  // Ctrl/Cmd+B — жирный, Ctrl/Cmd+I — курсив, как в большинстве редакторов.
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (!(event.metaKey || event.ctrlKey)) return;
    const key = event.key.toLowerCase();
    if (key === 'b') {
      event.preventDefault();
      runAction('bold');
    } else if (key === 'i') {
      event.preventDefault();
      runAction('italic');
    }
  };

  return (
    <div className={styles.editor}>
      <div className={styles.bar}>
        <div className={styles.toolbar} role="toolbar" aria-label="Форматирование">
          {TOOLBAR.map((button) => (
            <button
              key={button.name}
              type="button"
              title={button.title}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => runAction(button.name)}
            >
              {button.label}
            </button>
          ))}
        </div>
        <div className={styles.modes}>
          <button
            type="button"
            className={!preview ? styles.modeActive : undefined}
            aria-pressed={!preview}
            onClick={() => setPreview(false)}
          >
            Редактировать
          </button>
          <button
            type="button"
            className={preview ? styles.modeActive : undefined}
            aria-pressed={preview}
            onClick={() => setPreview(true)}
          >
            Превью
          </button>
        </div>
      </div>

      {preview ? (
        <div className={styles.preview}>
          <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeSanitize]}>
            {value || '_Пусто._'}
          </ReactMarkdown>
        </div>
      ) : (
        <textarea
          ref={textareaRef}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={onKeyDown}
          rows={rows}
          placeholder={placeholder}
          autoFocus={autoFocus}
        />
      )}
    </div>
  );
}
