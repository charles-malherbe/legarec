import { Catch, HttpException, Inject, type ArgumentsHost, type ExceptionFilter } from '@nestjs/common';
import type { Response } from 'express';
import { LOGGER, type AppLogger } from '../logging/logger';

/** Every refusal of the service: a status, a stable code, and facts that are never a value that was sent. */
export class ApiError extends Error {
  override readonly name = 'ApiError';
  constructor(
    readonly status: number,
    readonly code: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(code);
  }
}
export const unauthorized = () => new ApiError(401, 'UNAUTHORIZED');
export const forbidden = () => new ApiError(403, 'FORBIDDEN');
export const notFound = () => new ApiError(404, 'NOT_FOUND');
export const invalid = (details: Record<string, unknown> = {}) => new ApiError(422, 'INVALID', details);
export const tooMany = (retryAfter: number) => new ApiError(429, 'TOO_MANY', { retryAfter });

const BY_STATUS: Record<number, string> = {
  400: 'INVALID_REQUEST',
  401: 'UNAUTHORIZED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  405: 'NOT_FOUND',
  413: 'TOO_LARGE',
  415: 'UNSUPPORTED_TYPE',
  422: 'INVALID',
  429: 'TOO_MANY',
};

export function toApiError(error: unknown): ApiError | null {
  if (error instanceof ApiError) return error;
  if (error instanceof HttpException)
    return error.getStatus() < 500 ? new ApiError(error.getStatus(), BY_STATUS[error.getStatus()] ?? 'INVALID_REQUEST') : null;
  // Thrown by the body parser of Express, before any controller.
  const status = (error as { status?: unknown; type?: unknown } | null)?.type !== undefined ? (error as { status?: unknown }).status : undefined;
  if (typeof status === 'number' && status >= 400 && status < 500) return new ApiError(status, BY_STATUS[status] ?? 'INVALID_REQUEST');
  return null;
}

@Catch()
export class ApiErrorFilter implements ExceptionFilter {
  constructor(@Inject(LOGGER) private readonly logger: AppLogger) {}

  catch(error: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();
    const known = toApiError(error);
    if (!known) this.logger.error(error instanceof Error ? error : { errorType: 'unknown' }, 'unexpected');
    const answer = known ?? new ApiError(500, 'INTERNAL');
    if (answer.status === 429 && typeof answer.details.retryAfter === 'number') response.setHeader('Retry-After', String(answer.details.retryAfter));
    response.status(answer.status).json({ error: { code: answer.code, ...answer.details } });
  }
}
