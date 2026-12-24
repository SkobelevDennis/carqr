/**
 * Ошибка с HTTP-статусом и машиночитаемым кодом.
 * Используется в контроллерах и middlewares; errorHandler превращает её в JSON-ответ.
 */
export class HttpError extends Error {
  readonly statusCode: number;
  readonly code: string;
  /** Дополнительные HTTP-заголовки ответа (например, Retry-After для 429). */
  readonly headers?: Record<string, string>;

  constructor(
    statusCode: number,
    code: string,
    message?: string,
    headers?: Record<string, string>,
  ) {
    super(message ?? code);
    this.name = 'HttpError';
    this.statusCode = statusCode;
    this.code = code;
    if (headers) this.headers = headers;
  }
}
