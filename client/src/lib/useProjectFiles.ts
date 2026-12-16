import { useCallback, useEffect, useState } from 'react';
import type { ProjectFileDto } from '@sptt/shared';
import { api, ApiError, uploadFile } from './api';
import { toast } from '../stores/toastStore';

/** Цель файлов: блок «Файлы» задачи или документа. */
export interface FileTarget {
  taskId?: string;
  documentId?: string;
}

/**
 * Файлы задачи/документа: явно прикреплённые + упомянутые в их Markdown.
 * Загрузка привязывает файл к блоку «Файлы», открепление убирает только
 * явную привязку (ссылка в тексте остаётся).
 */
export function useProjectFiles(
  projectId: string,
  target: FileTarget,
): {
  files: ProjectFileDto[];
  pending: boolean;
  upload: (files: Iterable<File>) => Promise<void>;
  detach: (fileId: string) => Promise<void>;
} {
  const [files, setFiles] = useState<ProjectFileDto[]>([]);
  const [pending, setPending] = useState(false);
  const { taskId, documentId } = target;
  const targetKey = taskId ?? documentId ?? '';

  const load = useCallback(async (): Promise<void> => {
    if (!projectId || !targetKey) return;
    const base = taskId
      ? `/api/projects/${projectId}/tasks/${taskId}`
      : `/api/projects/${projectId}/documents/${documentId}`;
    try {
      const payload = await api.get<{ files: ProjectFileDto[] }>(`${base}/files`);
      setFiles(payload.files);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Не удалось загрузить файлы');
    }
  }, [projectId, taskId, documentId, targetKey]);

  useEffect(() => {
    void load();
  }, [load]);

  const upload = async (list: Iterable<File>): Promise<void> => {
    const list2 = [...list];
    if (list2.length === 0) return;
    setPending(true);
    try {
      for (const file of list2) {
        // eslint-disable-next-line no-await-in-loop
        await uploadFile(projectId, file, { taskId, documentId });
      }
      await load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Не удалось загрузить файл');
    } finally {
      setPending(false);
    }
  };

  const detach = async (fileId: string): Promise<void> => {
    setPending(true);
    try {
      const base = taskId
        ? `/api/projects/${projectId}/tasks/${taskId}`
        : `/api/projects/${projectId}/documents/${documentId}`;
      await api.delete(`${base}/files/${fileId}`);
      await load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Не удалось открепить файл');
    } finally {
      setPending(false);
    }
  };

  return { files, pending, upload, detach };
}

/** Размер файла в человекочитаемом виде. */
export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} КБ`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`;
}
