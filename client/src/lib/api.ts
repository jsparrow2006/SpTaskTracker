/** Типизированный REST-клиент. Все запросы — с cookie-сессией. */

export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;
  /**
   * Ошибки валидации по полям формы: `{ email: 'Некорректный email' }`.
   * Клиент выводит их под соответствующими инпутами.
   */
  readonly fields: Record<string, string>;

  constructor(status: number, message: string, code?: string, fields: Record<string, string> = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  signal?: AbortSignal;
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, signal } = options;

  const response = await fetch(path, {
    method,
    credentials: 'include',
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal,
  });

  if (response.status === 204) return undefined as T;

  const text = await response.text();
  let payload: unknown = undefined;
  if (text.length > 0) {
    try {
      payload = JSON.parse(text) as unknown;
    } catch {
      payload = undefined;
    }
  }

  if (!response.ok) throw await toApiError(response.status, payload);
  return payload as T;
}

/** Собрать `ApiError` из тела ответа (сообщение, code, fields по полям). */
async function toApiError(status: number, payload: unknown): Promise<ApiError> {
  const message =
    typeof payload === 'object' && payload !== null && 'error' in payload
      ? String((payload as { error: unknown }).error)
      : `Ошибка ${status}`;
  const code =
    typeof payload === 'object' && payload !== null && 'code' in payload
      ? String((payload as { code: unknown }).code)
      : undefined;
  const rawFields =
    typeof payload === 'object' && payload !== null && 'fields' in payload
      ? (payload as { fields: unknown }).fields
      : undefined;
  const fields: Record<string, string> = {};
  if (typeof rawFields === 'object' && rawFields !== null && !Array.isArray(rawFields)) {
    for (const [key, value] of Object.entries(rawFields as Record<string, unknown>)) {
      if (typeof value === 'string') fields[key] = value;
    }
  }
  return new ApiError(status, message, code, fields);
}

export interface UploadedFile {
  id: string;
  url: string;
  filename: string;
  mime: string;
  size: number;
}

/** Куда привязать файл при загрузке: к блоку «Файлы» задачи или документа. */
export interface UploadTarget {
  taskId?: string;
  documentId?: string;
}

/** Загрузить вложение проекта (multipart, поле `file`), опционально привязать. */
export async function uploadFile(projectId: string, file: File, target?: UploadTarget): Promise<UploadedFile> {
  const params = new URLSearchParams();
  if (target?.taskId) params.set('taskId', target.taskId);
  if (target?.documentId) params.set('documentId', target.documentId);
  const query = params.size > 0 ? `?${params.toString()}` : '';
  const form = new FormData();
  form.append('file', file);
  const response = await fetch(`/api/projects/${projectId}/files${query}`, {
    method: 'POST',
    credentials: 'include',
    body: form,
  });
  const text = await response.text();
  let payload: unknown;
  try {
    payload = JSON.parse(text) as unknown;
  } catch {
    payload = undefined;
  }
  if (!response.ok) throw await toApiError(response.status, payload);
  return (payload as { file: UploadedFile }).file;
}

export const api = {
  get: <T>(path: string, signal?: AbortSignal) => request<T>(path, { signal }),
  post: <T>(path: string, body?: unknown) => request<T>(path, { method: 'POST', body }),
  put: <T>(path: string, body?: unknown) => request<T>(path, { method: 'PUT', body }),
  patch: <T>(path: string, body?: unknown) => request<T>(path, { method: 'PATCH', body }),
  delete: <T>(path: string) => request<T>(path, { method: 'DELETE' }),
};

/** Загрузить логотип проекта (multipart, поле `file`, до 2 МБ). */
export async function putProjectLogo(projectId: string, file: File): Promise<void> {
  const form = new FormData();
  form.append('file', file);
  const response = await fetch(`/api/projects/${projectId}/logo`, {
    method: 'PUT',
    credentials: 'include',
    body: form,
  });
  if (!response.ok) {
    const payload = (await response.json().catch(() => ({}))) as { error?: string };
    throw new ApiError(response.status, payload.error ?? 'Не удалось загрузить логотип');
  }
}
