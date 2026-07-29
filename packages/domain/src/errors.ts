/**
 * Typed application errors.
 *
 * The platform must never silently swallow a failure. Every service call
 * either returns data or throws one of these, so the UI can show the user
 * what actually happened instead of a generic message.
 */

export type AppErrorCode =
  | 'unauthenticated'
  | 'forbidden'
  | 'not_found'
  | 'validation_failed'
  | 'workload_blocked'
  | 'conflict'
  | 'rate_limited'
  | 'offline'
  | 'server_error';

export class AppError extends Error {
  readonly code: AppErrorCode;
  readonly details?: unknown;
  /** Message safe to display to an end user, in their language. */
  readonly userMessage: string;

  constructor(code: AppErrorCode, userMessage: string, options?: { cause?: unknown; details?: unknown }) {
    super(userMessage, { cause: options?.cause });
    this.name = 'AppError';
    this.code = code;
    this.userMessage = userMessage;
    this.details = options?.details;
  }
}

/** Raised when an assignment is refused by the workload protection module. */
export class WorkloadBlockedError extends AppError {
  readonly projectedHours: number;
  readonly thresholdHours: number;
  readonly canOverride: boolean;

  constructor(message: string, info: { projectedHours: number; thresholdHours: number; canOverride: boolean }) {
    super('workload_blocked', message, { details: info });
    this.name = 'WorkloadBlockedError';
    this.projectedHours = info.projectedHours;
    this.thresholdHours = info.thresholdHours;
    this.canOverride = info.canOverride;
  }
}

interface PostgrestLikeError {
  message?: string;
  code?: string;
  details?: string;
  hint?: string;
}

/**
 * Maps a PostgreSQL/PostgREST failure onto an AppError.
 *
 * The database raises exceptions with meaningful SQLSTATE codes
 * (insufficient_privilege, check_violation, ...) and Portuguese messages
 * written for the end user, so those messages are surfaced rather than
 * replaced with something vaguer.
 */
export function toAppError(error: unknown): AppError {
  if (error instanceof AppError) return error;

  const err = error as PostgrestLikeError;
  const message = err?.message ?? 'Ocorreu um erro inesperado.';
  const code = err?.code ?? '';

  switch (code) {
    case '42501': // insufficient_privilege
      return new AppError('forbidden', message, { cause: error });
    case 'PGRST301':
    case '401':
      return new AppError('unauthenticated', 'A sessão expirou. Inicie sessão novamente.', { cause: error });
    case 'P0002': // no_data_found
    case 'PGRST116':
      return new AppError('not_found', message, { cause: error });
    case '23514': // check_violation
    case '23502': // not_null_violation
    case '22P02': // invalid_text_representation
      return new AppError('validation_failed', message, { cause: error });
    case '23505': // unique_violation
      return new AppError('conflict', message, { cause: error });
    case '2F004':
    case '23001': // restrict_violation (append-only guards)
      return new AppError('forbidden', message, { cause: error });
    default:
      break;
  }

  if (typeof message === 'string') {
    if (/permission denied/i.test(message)) {
      return new AppError('forbidden', 'Não tem permissão para executar esta ação.', { cause: error });
    }
    if (/failed to fetch|networkerror|load failed/i.test(message)) {
      return new AppError('offline', 'Sem ligação ao servidor. Verifique a sua ligação à Internet.', {
        cause: error,
      });
    }
  }

  return new AppError('server_error', message, { cause: error });
}

/** True when the operation may reasonably be retried. */
export function isRetryable(error: AppError): boolean {
  return error.code === 'offline' || error.code === 'server_error' || error.code === 'rate_limited';
}
