import { CallHandler, ExecutionContext } from '@nestjs/common';
import { of, throwError } from 'rxjs';
import { LoggingInterceptor, sanitizeRequestUrl } from './logging.interceptor';

describe('sanitizeRequestUrl', () => {
  it('drops the query string and fragment', () => {
    expect(sanitizeRequestUrl('/api/orders?phone=0555123456&q=secret#x')).toBe('/api/orders');
  });

  it('keeps a plain path untouched', () => {
    expect(sanitizeRequestUrl('/api/products/abc')).toBe('/api/products/abc');
  });

  it('handles a missing url', () => {
    expect(sanitizeRequestUrl(undefined)).toBe('/');
    expect(sanitizeRequestUrl(null)).toBe('/');
  });

  it('caps very long paths', () => {
    const long = '/' + 'a'.repeat(500);
    const out = sanitizeRequestUrl(long);
    expect(out.length).toBe(201);
    expect(out.endsWith('…')).toBe(true);
  });
});

describe('LoggingInterceptor', () => {
  const makeContext = (url: string) =>
    ({
      switchToHttp: () => ({
        getRequest: () => ({ method: 'GET', url }),
        getResponse: () => ({ statusCode: 200 }),
      }),
    }) as unknown as ExecutionContext;

  const makeInterceptor = () => {
    const interceptor = new LoggingInterceptor();
    const logger = { log: jest.fn(), error: jest.fn() };
    (interceptor as unknown as { logger: typeof logger }).logger = logger;
    return { interceptor, logger };
  };

  it('logs the path without the query string', (done) => {
    const { interceptor, logger } = makeInterceptor();

    interceptor
      .intercept(makeContext('/api/orders?phone=0555123456&q=secret'), { handle: () => of('ok') } as CallHandler)
      .subscribe({
        complete: () => {
          const joined = logger.log.mock.calls.map((c) => c[0]).join('\n');
          expect(joined).toContain('GET /api/orders');
          expect(joined).not.toContain('0555123456');
          expect(joined).not.toContain('secret');
          done();
        },
      });
  });

  it('logs the sanitized path on error too', (done) => {
    const { interceptor, logger } = makeInterceptor();

    interceptor
      .intercept(makeContext('/api/orders?cursor=abc'), {
        handle: () => throwError(() => Object.assign(new Error('boom'), { status: 500 })),
      } as CallHandler)
      .subscribe({
        error: () => {
          const joined = logger.error.mock.calls.map((c) => c[0]).join('\n');
          expect(joined).toContain('GET /api/orders 500');
          expect(joined).not.toContain('cursor=abc');
          done();
        },
      });
  });
});
