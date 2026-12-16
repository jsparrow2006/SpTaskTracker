/** Единые HTTP-ошибки API. */

export class ApiError extends Error {
  readonly statusCode: number;
  readonly code?: string;

  constructor(statusCode: number, message: string, code?: string) {
    super(message);
    this.name = 'ApiError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export const badRequest = (message: string, code?: string): ApiError =>
  new ApiError(400, message, code);

export const unauthorized = (message = 'Требуется авторизация'): ApiError =>
  new ApiError(401, message);

export const forbidden = (message = 'Недостаточно прав'): ApiError =>
  new ApiError(403, message);

/**
 * 404 и для отсутствующего ресурса, и для чужого проекта — чтобы не
 * раскрывать существование проектов.
 */
export const notFound = (message = 'Не найдено'): ApiError => new ApiError(404, message);

export const conflict = (message: string, code?: string): ApiError =>
  new ApiError(409, message, code);

export const gone = (message: string, code?: string): ApiError => new ApiError(410, message, code);
