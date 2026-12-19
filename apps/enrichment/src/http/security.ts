import type { NextFunction, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import type { AppLogger } from '../logging/logger';
import type { KeyedRequest } from '../auth/guard';

/** Server to server: no page, no frame, no cache, no CORS header ever. */
export function securityHeaders(_request: Request, response: Response, next: NextFunction): void {
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Referrer-Policy', 'no-referrer');
  response.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
  response.setHeader('X-Frame-Options', 'DENY');
  response.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  next();
}

/**
 * One line per request: method, the route as declared (never the path that was asked, nor its query), status, duration and
 * the id of the key. Nothing a caller typed reaches it.
 */
export function accessLog(logger: AppLogger) {
  return (request: Request, response: Response, next: NextFunction): void => {
    const started = performance.now();
    const requestId = randomUUID();
    response.setHeader('X-Request-Id', requestId);
    response.on('finish', () => {
      const route = (request as Request & { route?: { path?: unknown } }).route?.path;
      logger.info(
        {
          requestId,
          method: request.method,
          route: typeof route === 'string' ? `${request.baseUrl}${route}` : 'unmatched',
          status: response.statusCode,
          ms: Math.round(performance.now() - started),
          key: (request as KeyedRequest).apiKey?.id,
        },
        'request',
      );
    });
    next();
  };
}
