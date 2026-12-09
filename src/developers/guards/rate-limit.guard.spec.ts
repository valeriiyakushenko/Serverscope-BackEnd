import { ExecutionContext, HttpException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import Redis from 'ioredis';
import { RateLimitGuard } from './rate-limit.guard';

function run(
  evalResult: () => Promise<unknown>,
  request: Record<string, unknown>,
  tier?: string,
) {
  const evalMock = jest.fn(evalResult);
  const headers: Record<string, unknown> = {};
  const context = {
    switchToHttp: () => ({
      getRequest: () => request,
      getResponse: () => ({
        setHeader: (k: string, v: unknown) => (headers[k] = v),
      }),
    }),
    getHandler: () => undefined,
    getClass: () => undefined,
  } as unknown as ExecutionContext;
  const reflector = { getAllAndOverride: () => tier } as unknown as Reflector;
  const guard = new RateLimitGuard(
    { eval: evalMock } as unknown as Redis,
    reflector,
  );
  return { promise: guard.canActivate(context), evalMock, headers };
}

const allow = () => Promise.resolve([1, 5, 0, 1]);

describe('RateLimitGuard', () => {
  it('uses the key bucket and tariff when an API key is present', async () => {
    const { promise, evalMock } = run(allow, {
      ip: '1.2.3.4',
      apiKey: { id: 7, tariff: 'pro' },
    });
    await expect(promise).resolves.toBe(true);
    expect(evalMock.mock.calls[0].slice(2, 5)).toEqual([
      'rate_limit:key:7',
      100,
      100 / 60,
    ]);
  });

  it('uses the per-IP site bucket without a key', async () => {
    const { promise, evalMock } = run(allow, { ip: '1.2.3.4' });
    await expect(promise).resolves.toBe(true);
    expect(evalMock.mock.calls[0].slice(2, 5)).toEqual([
      'rate_limit:ip:site:1.2.3.4',
      60,
      1,
    ]);
  });

  it('uses the stricter auth bucket on routes marked auth', async () => {
    const { promise, evalMock } = run(allow, { ip: '1.2.3.4' }, 'auth');
    await expect(promise).resolves.toBe(true);
    expect(evalMock.mock.calls[0].slice(2, 5)).toEqual([
      'rate_limit:ip:auth:1.2.3.4',
      5,
      5 / 60,
    ]);
  });

  it('answers 429 with Retry-After when the bucket is empty', async () => {
    const { promise, headers } = run(() => Promise.resolve([0, 0, 12, 60]), {
      ip: '1.2.3.4',
    });
    await expect(promise).rejects.toBeInstanceOf(HttpException);
    expect(headers['Retry-After']).toBe(12);
  });

  it('lets the request through when Redis is down', async () => {
    const { promise } = run(() => Promise.reject(new Error('down')), {
      ip: '1.2.3.4',
    });
    await expect(promise).resolves.toBe(true);
  });
});
