import { ExecutionContext } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import { lastValueFrom, of } from 'rxjs';
import {
  RedisCacheInterceptor,
  secondsToNextRefresh,
} from './redis-cache.interceptor';

const at = (iso: string) => Date.parse(iso);

describe('secondsToNextRefresh', () => {
  it('expires at 5 minutes past each collection slot', () => {
    expect(secondsToNextRefresh(at('2026-12-10T10:00:00Z'))).toBe(5 * 60);
    expect(secondsToNextRefresh(at('2026-12-10T10:04:59Z'))).toBe(1);
    expect(secondsToNextRefresh(at('2026-12-10T10:05:00Z'))).toBe(15 * 60);
    expect(secondsToNextRefresh(at('2026-12-10T10:19:30Z'))).toBe(30);
    expect(secondsToNextRefresh(at('2026-12-10T10:50:00Z'))).toBe(15 * 60);
    expect(secondsToNextRefresh(at('2026-12-10T10:59:59.900Z'))).toBe(301);
  });
});

describe('RedisCacheInterceptor', () => {
  function setup(redis: Record<string, unknown>, cacheEnabled?: string) {
    const headers: Record<string, string> = {};
    const context = {
      switchToHttp: () => ({
        getRequest: () => ({ originalUrl: '/servers?appid=1' }),
        getResponse: () => ({
          setHeader: (k: string, v: string) => (headers[k] = v),
        }),
      }),
    } as unknown as ExecutionContext;
    const handler = jest.fn(() => of({ fromDb: true }));
    const config = { get: () => cacheEnabled } as unknown as ConfigService;
    const interceptor = new RedisCacheInterceptor(
      redis as unknown as Redis,
      config,
    );
    const run = async () =>
      lastValueFrom(await interceptor.intercept(context, { handle: handler }));
    return { run, handler, headers };
  }

  it('serves a hit without calling the handler', async () => {
    const { run, handler, headers } = setup({
      get: jest.fn().mockResolvedValue('{"cached":true}'),
    });
    await expect(run()).resolves.toEqual({ cached: true });
    expect(handler).not.toHaveBeenCalled();
    expect(headers['X-Cache']).toBe('HIT');
  });

  it('stores a miss until the next refresh', async () => {
    const set = jest.fn<Promise<string>, unknown[]>().mockResolvedValue('OK');
    const { run, headers } = setup({
      get: jest.fn().mockResolvedValue(null),
      set,
    });
    await expect(run()).resolves.toEqual({ fromDb: true });
    expect(headers['X-Cache']).toBe('MISS');
    expect(set.mock.calls[0].slice(0, 3)).toEqual([
      'cache:/servers?appid=1',
      '{"fromDb":true}',
      'EX',
    ]);
  });

  it('goes to the database when Redis is down', async () => {
    const { run } = setup({
      get: jest.fn().mockRejectedValue(new Error('down')),
      set: jest.fn().mockRejectedValue(new Error('down')),
    });
    await expect(run()).resolves.toEqual({ fromDb: true });
  });

  it('does nothing when CACHE_ENABLED=false', async () => {
    const get = jest.fn();
    const { run, headers } = setup({ get }, 'false');
    await expect(run()).resolves.toEqual({ fromDb: true });
    expect(get).not.toHaveBeenCalled();
    expect(headers['X-Cache']).toBeUndefined();
  });
});
