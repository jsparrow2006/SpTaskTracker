import { useEffect, useRef, useState } from 'react';
import type { FilterPresetDto } from '@sptt/shared';
import { api, ApiError } from '../../lib/api';
import { sameFilters, type TaskFilters } from '../../lib/taskFilters';
import { useTaskViewStore } from '../../stores/taskViewStore';
import { toast } from '../../stores/toastStore';
import styles from './PresetsMenu.module.scss';

/**
 * Кнопка «Пресеты» с выпадающим меню: сохранённые наборы фильтров
 * (личные, на пользователя, в БД). Клик по пресету — применить его фильтры;
 * внизу меню — поле для сохранения текущих фильтров новым пресетом.
 * Активный пресет (фильтры совпадают с текущими) подсвечен.
 */
export function PresetsMenu(): React.JSX.Element {
  const projectId = useTaskViewStore((state) => state.projectId);
  const filters = useTaskViewStore((state) => state.filters);
  const patch = useTaskViewStore((state) => state.patch);

  const [open, setOpen] = useState(false);
  /** null — ещё не загружено; [] — пресетов нет. */
  const [presets, setPresets] = useState<FilterPresetDto[] | null>(null);
  const [newName, setNewName] = useState('');
  const [saving, setSaving] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);

  // Смена проекта — свои пресеты.
  useEffect(() => {
    setPresets(null);
    setNewName('');
    setRenamingId(null);
    setOpen(false);
  }, [projectId]);

  // Загрузка при появлении проекта (а не лениво при открытии): активный
  // пресет подсвечен на кнопке сразу после перезагрузки страницы.
  useEffect(() => {
    if (presets !== null || !projectId) return;
    let cancelled = false;
    api
      .get<{ presets: FilterPresetDto[] }>(`/api/projects/${projectId}/filter-presets`)
      .then((payload) => {
        if (!cancelled) setPresets(payload.presets);
      })
      .catch((error: unknown) => {
        if (!cancelled) toast.error(error instanceof ApiError ? error.message : 'Не удалось загрузить пресеты');
      });
    return () => {
      cancelled = true;
    };
  }, [presets, projectId]);

  // Закрытие по клику вне и Escape.
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent): void => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const activePreset = presets?.find((preset) => sameFilters(preset.filters, filters));

  const applyPreset = (preset: FilterPresetDto): void => {
    patch(preset.filters);
    setOpen(false);
  };

  const saveCurrent = async (): Promise<void> => {
    const name = newName.trim();
    if (!name || saving) return;
    setSaving(true);
    try {
      const payload = await api.post<{ preset: FilterPresetDto }>(`/api/projects/${projectId}/filter-presets`, {
        name,
        filters,
      });
      setPresets((current) => [...(current ?? []), payload.preset].sort((a, b) => a.name.localeCompare(b.name, 'ru')));
      setNewName('');
      toast.success(`Пресет «${name}» сохранён`);
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : 'Не удалось сохранить пресет');
    } finally {
      setSaving(false);
    }
  };

  const startRename = (preset: FilterPresetDto): void => {
    setRenamingId(preset.id);
    setRenameValue(preset.name);
  };

  const commitRename = async (preset: FilterPresetDto): Promise<void> => {
    const name = renameValue.trim();
    setRenamingId(null);
    if (!name || name === preset.name) return;
    try {
      const payload = await api.patch<{ preset: FilterPresetDto }>(
        `/api/projects/${projectId}/filter-presets/${preset.id}`,
        { name },
      );
      setPresets((current) =>
        (current ?? []).map((item) => (item.id === payload.preset.id ? payload.preset : item)).sort((a, b) => a.name.localeCompare(b.name, 'ru')),
      );
      toast.success('Пресет переименован');
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : 'Не удалось переименовать пресет');
    }
  };

  const removePreset = async (preset: FilterPresetDto): Promise<void> => {
    try {
      await api.delete(`/api/projects/${projectId}/filter-presets/${preset.id}`);
      setPresets((current) => (current ?? []).filter((item) => item.id !== preset.id));
      toast.success(`Пресет «${preset.name}» удалён`);
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : 'Не удалось удалить пресет');
    }
  };

  return (
    <div className={styles.root} ref={rootRef}>
      <button
        type="button"
        className={activePreset ? styles.triggerActive : styles.trigger}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        ★ {activePreset ? activePreset.name : 'Пресеты'}
      </button>

      {open ? (
        <div className={styles.menu} role="menu" aria-label="Пресеты фильтров">
          <div className={styles.list}>
            {presets === null ? <div className={styles.hint}>Загрузка…</div> : null}
            {presets?.length === 0 ? <div className={styles.hint}>Пресетов пока нет</div> : null}
            {presets?.map((preset) => (
              <div key={preset.id} className={styles.row}>
                {renamingId === preset.id ? (
                  <input
                    className={styles.renameInput}
                    value={renameValue}
                    autoFocus
                    maxLength={50}
                    aria-label="Новое название пресета"
                    onChange={(event) => setRenameValue(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') void commitRename(preset);
                      if (event.key === 'Escape') setRenamingId(null);
                    }}
                    onBlur={() => void commitRename(preset)}
                  />
                ) : (
                  <button
                    type="button"
                    className={preset === activePreset ? styles.itemActive : styles.item}
                    role="menuitem"
                    onClick={() => applyPreset(preset)}
                  >
                    {preset.name}
                  </button>
                )}
                {renamingId !== preset.id ? (
                  <span className={styles.actions}>
                    <button
                      type="button"
                      className={styles.iconButton}
                      aria-label={`Переименовать пресет «${preset.name}»`}
                      onClick={() => startRename(preset)}
                    >
                      ✎
                    </button>
                    <button
                      type="button"
                      className={styles.iconButton}
                      aria-label={`Удалить пресет «${preset.name}»`}
                      onClick={() => void removePreset(preset)}
                    >
                      ×
                    </button>
                  </span>
                ) : null}
              </div>
            ))}
          </div>

          <div className={styles.divider} />
          <div className={styles.saveRow}>
            <input
              className={styles.saveInput}
              value={newName}
              placeholder="Сохранить текущие фильтры…"
              maxLength={50}
              aria-label="Название нового пресета"
              onChange={(event) => setNewName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') void saveCurrent();
              }}
            />
            <button
              type="button"
              className={styles.saveButton}
              disabled={saving || !newName.trim()}
              onClick={() => void saveCurrent()}
            >
              ★
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
