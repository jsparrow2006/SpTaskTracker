import { useRef, useState, type DragEvent, type KeyboardEvent, type ClipboardEvent } from 'react';
import { MD_ACTIONS, applyMdAction, type MdActionName } from '../../lib/md';
import { ApiError, uploadFile } from '../../lib/api';
import { useProjectStore } from '../../stores/projectStore';
import { toast } from '../../stores/toastStore';
import { MarkdownView } from './MarkdownView';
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

function isImageFile(file: File): boolean {
  return file.type.startsWith('image/');
}

/**
 * Markdown-редактор с панелью форматирования, переключателем
 * «Редактировать / Превью» и загрузкой вложений: картинки и файлы можно
 * вставить кнопкой, из буфера обмена (Ctrl+V) или перетащить на редактор.
 *
 * Превью — просмотр: клик по картинке (в режиме правки) открывает рамку
 * с угловыми ручками для масштабирования (MarkdownView).
 */
export function MarkdownEditor({
  value,
  onChange,
  rows = 12,
  placeholder = 'Текст в Markdown…',
  autoFocus = false,
}: MarkdownEditorProps): React.JSX.Element {
  const [preview, setPreview] = useState(false);
  const [uploading, setUploading] = useState(false);
  const projectId = useProjectStore((state) => state.current?.project.id) ?? '';
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  // Актуальное значение для последовательной вставки нескольких файлов.
  const valueRef = useRef(value);
  valueRef.current = value;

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

  /**
   * Загрузить файлы и вставить ссылки: картинки — `![имя](url)`,
   * прочие файлы — `[имя](url)`. Вставка идёт в позицию каретки
   * (для нескольких файлов — последовательно, друг за другом).
   */
  const handleFiles = async (files: Iterable<File>): Promise<void> => {
    if (!projectId) {
      toast.error('Проект не загружен');
      return;
    }
    const list = [...files];
    if (list.length === 0) return;

    setUploading(true);
    const el = textareaRef.current;
    let caret = el && document.activeElement === el ? el.selectionStart : valueRef.current.length;
    let text = valueRef.current;

    for (const file of list) {
      try {
        const uploaded = await uploadFile(projectId, file);
        const markdown = isImageFile(file)
          ? `![${uploaded.filename}](${uploaded.url})`
          : `[${uploaded.filename}](${uploaded.url})`;
        text = `${text.slice(0, caret)}${markdown}${text.slice(caret)}`;
        caret += markdown.length;
        onChange(text);
        valueRef.current = text;
      } catch (err) {
        toast.error(err instanceof ApiError ? err.message : `Не удалось загрузить ${file.name}`);
      }
    }

    setUploading(false);
    requestAnimationFrame(() => {
      if (!el) return;
      el.focus();
      el.setSelectionRange(caret, caret);
    });
  };

  const onPaste = (event: ClipboardEvent<HTMLTextAreaElement>): void => {
    const files = event.clipboardData?.files;
    if (files && files.length > 0) {
      event.preventDefault();
      void handleFiles(files);
    }
  };

  const onDrop = (event: DragEvent<HTMLTextAreaElement>): void => {
    const files = event.dataTransfer?.files;
    if (files && files.length > 0) {
      event.preventDefault();
      void handleFiles(files);
    }
  };

  const pickImage = (): void => imageInputRef.current?.click();
  const pickFile = (): void => fileInputRef.current?.click();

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
          <span className={styles.divider} aria-hidden="true" />
          <button type="button" title="Вставить картинку (или перетащить / Ctrl+V)" disabled={uploading} onClick={pickImage}>
            🖼
          </button>
          <button type="button" title="Вставить файл (или перетащить / Ctrl+V)" disabled={uploading} onClick={pickFile}>
            📎
          </button>
        </div>
        <div className={styles.modes}>
          {uploading ? <span className={styles.uploading}>Загрузка…</span> : null}
          <button
            type="button"
            className={!preview ? styles.modeActive : undefined}
            aria-pressed={!preview}
            onClick={() => setPreview(false)}
          >
            Текст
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

      <input
        ref={imageInputRef}
        type="file"
        accept="image/png,image/jpeg,image/gif,image/webp,image/svg+xml"
        multiple
        hidden
        onChange={(event) => {
          if (event.target.files) void handleFiles(event.target.files);
          event.target.value = '';
        }}
      />
      <input
        ref={fileInputRef}
        type="file"
        multiple
        hidden
        onChange={(event) => {
          if (event.target.files) void handleFiles(event.target.files);
          event.target.value = '';
        }}
      />

      {preview ? (
        <div className={styles.preview}>
          {value ? (
            <MarkdownView value={value} interactive onChange={onChange} />
          ) : (
            '_Пусто._'
          )}
        </div>
      ) : (
        <textarea
          ref={textareaRef}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={onKeyDown}
          onPaste={onPaste}
          onDrop={onDrop}
          rows={rows}
          placeholder={placeholder}
          autoFocus={autoFocus}
        />
      )}
    </div>
  );
}
