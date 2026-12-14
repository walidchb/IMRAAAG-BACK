import {
  Injectable,
  NestInterceptor,
  ExecutionContext,
  CallHandler,
  Logger,
} from '@nestjs/common';
import { Observable, throwError } from 'rxjs';
import { catchError, tap } from 'rxjs/operators';
import { randomUUID } from 'crypto';

/**
 * Request paths are safe to log; query strings are not. Search terms, phone numbers,
 * cursors and tokens can all appear there, so the logger records only the pathname
 * (and caps its length to bound log volume).
 */
export function sanitizeRequestUrl(url: string | undefined | null): string {
  if (!url) return '/';
  const path = url.split('?')[0].split('#')[0];
  return path.length > 200 ? `${path.slice(0, 200)}…` : path;
}

@Injectable()
export class LoggingInterceptor implements NestInterceptor {
  private readonly logger = new Logger('HTTP');

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<Request>();
    const { method, url } = request;
    const safeUrl = sanitizeRequestUrl(url);
    const requestId = randomUUID().slice(0, 8);
    const startTime = Date.now();

    (request as unknown as Record<string, unknown>)['requestId'] = requestId;

    this.logger.log(`[${requestId}] --> ${method} ${safeUrl}`);

    return next.handle().pipe(
      tap(() => {
        const response = context.switchToHttp().getResponse();
        const duration = Date.now() - startTime;
        this.logger.log(
          `[${requestId}] <-- ${method} ${safeUrl} ${response.statusCode} ${duration}ms`,
        );
      }),
      catchError((error) => {
        const duration = Date.now() - startTime;
        const status = error?.status || 500;
        this.logger.error(
          `[${requestId}] <-- ${method} ${safeUrl} ${status} ${duration}ms - ${error?.message || 'Unknown error'}`,
        );
        return throwError(() => error);
      }),
    );
  }
}
