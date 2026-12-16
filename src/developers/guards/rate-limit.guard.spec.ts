import { ExecutionContext, HttpException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import Redis from 'ioredis';
import { RateLimitGuard } from './rate-limit.guard';

function run(
  evalResult: () => Promise<unknown>,
  request: Record<string, unknown>,
  tier?: string,
  exemptIps?: string,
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
  const config = { get: () => exemptIps } as unknown as ConfigService;
  const guard = new RateLimitGuard(
    { eval: evalMock } as unknown as Redis,
    reflector,
    config,
  );
  return { promise: guard.canActivate(context), evalMock, headers };
}

const allow = () => Promise.resolve([1, 5, 0, 1]);

describe('RateLimitGuard', () => {
  it('uses the developer bucket and tariff when an API key is present', async () => {
    const { promise, evalMock } = run(allow, {
      ip: '1.2.3.4',
      apiKey: { id: 7, tariff: 'pro', developer: { id: 3 } },
    });
    await expect(promise).resolves.toBe(true);
    expect(evalMock.mock.calls[0].slice(2, 5)).toEqual([
      'rate_limit:developer:3',
      600,
      10,
    ]);
  });

  it('shares one bucket between all keys of a developer', async () => {
    const bucketOf = async (id: number, developerId: number) => {
      const { promise, evalMock } = run(allow, {
        apiKey: { id, tariff: 'free', developer: { id: developerId } },
      });
      await promise;
      return (evalMock.mock.calls[0] as unknown[])[2];
    };
    expect(await bucketOf(7, 3)).toBe(await bucketOf(8, 3));
    expect(await bucketOf(7, 3)).not.toBe(await bucketOf(9, 4));
  });

  it('limits a key without a developer by the key itself', async () => {
    const { promise, evalMock } = run(allow, {
      apiKey: { id: 7, tariff: 'free', developer: null },
    });
    await expect(promise).resolves.toBe(true);
    expect((evalMock.mock.calls[0] as unknown[])[2]).toBe('rate_limit:key:7');
  });

  it('gives a free key a higher limit than no key', async () => {
    const limitsOf = async (request: Record<string, unknown>) => {
      const { promise, evalMock } = run(allow, request);
      await promise;
      return (evalMock.mock.calls[0] as unknown[]).slice(3, 5) as number[];
    };
    const [keyBurst, keyRefill] = await limitsOf({
      apiKey: { id: 7, tariff: 'free', developer: { id: 3 } },
    });
    const [ipBurst, ipRefill] = await limitsOf({ ip: '1.2.3.4' });
    expect(keyBurst).toBeGreaterThan(ipBurst);
    expect(keyRefill).toBeGreaterThan(ipRefill);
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

  it('skips the per-IP limit for exempt addresses only', async () => {
    const exempt = run(
      allow,
      { ip: '::ffff:192.168.0.75' },
      undefined,
      '192.168.0.75, 10.0.0.1',
    );
    await expect(exempt.promise).resolves.toBe(true);
    expect(exempt.evalMock).not.toHaveBeenCalled();

    const other = run(allow, { ip: '192.168.0.76' }, undefined, '192.168.0.75');
    await other.promise;
    expect(other.evalMock).toHaveBeenCalled();

    const keyed = run(
      allow,
      {
        ip: '192.168.0.75',
        apiKey: { id: 7, tariff: 'free', developer: { id: 3 } },
      },
      undefined,
      '192.168.0.75',
    );
    await keyed.promise;
    expect(keyed.evalMock).toHaveBeenCalled();
  });

  it('lets the request through when Redis is down', async () => {
    const { promise } = run(() => Promise.reject(new Error('down')), {
      ip: '1.2.3.4',
    });
    await expect(promise).resolves.toBe(true);
  });
});
