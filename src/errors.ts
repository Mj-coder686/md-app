export type AppErrorCode =
  | 'E_FILE_TOO_LARGE'
  | 'E_UNSUPPORTED_FORMAT'
  | 'E_LEGACY_DOC'
  | 'E_INVALID_PDF'
  | 'E_CORRUPT_FILE'
  | 'E_ENCODING'
  | 'E_STORAGE_FULL'
  | 'E_STORAGE_UNAVAILABLE'
  | 'E_MISSING_DATA'
  | 'E_PDF_PASSWORD'
  | 'E_FORMAT_RESERVED';

/** Error with a stable code for tests and a friendly message for the UI. */
export class AppError extends Error {
  readonly code: AppErrorCode;
  constructor(code: AppErrorCode, userMessage: string) {
    super(userMessage);
    this.name = 'AppError';
    this.code = code;
  }
}

export function errorMessage(error: unknown, fallback = '操作失败，请重试。'): string {
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

export function isQuotaError(error: unknown): boolean {
  return error instanceof DOMException && (error.name === 'QuotaExceededError' || error.name === 'NS_ERROR_DOM_QUOTA_REACHED');
}
