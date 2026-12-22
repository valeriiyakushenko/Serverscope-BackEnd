import {
  ExecutionContext,
  HttpException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash } from 'crypto';
import Redis from 'ioredis';
import { Repository } from 'typeorm';
import { ApiKey } from '../api-key.entity';
import { ApiKeyGuard } from './api-key.guard';

const keyRow = (id: number, key: string, is_revoked: boolean) => ({
  id,
  key_hash: createHash('sha256').update(key).digest('hex'),
  is_revoked,
  developer: { id: 3 },
});
const rows = [
  keyRow(1, 'ss_live_active', false),
  keyRow(2, 'ss_live_revoked', true),
];

// tokens: how many wrong keys the address may still send
function run(header?: string, tokens = 5) {
  const request: Record<string, unknown> = {
    ip: '1.2.3.4',
    headers: header === undefined ? {} : { 'x-api-key': header },
  };
  const findOne = jest.fn(({ where }: { where: { key_hash: string } }) =>
    Promise.resolve(rows.find((r) => r.key_hash === where.key_hash) ?? null),
  );
  const spent: [string, number][] = [];
  const redisEval = (...args: unknown[]) => {
    const allowed = tokens >= 1 ? 1 : 0;
    const cost = args[6] as number;
    spent.push([args[2] as string, cost]);
    tokens -= allowed * cost;
    return Promise.resolve([allowed, tokens, allowed ? 0 : 7, 30]);
  };
  const headers: Record<string, unknown> = {};
  const response = {
    setHeader: (name: string, value: unknown) => (headers[name] = value),
  };
  const guard = new ApiKeyGuard(
    { findOne } as unknown as Repository<ApiKey>,
    { eval: redisEval } as unknown as Redis,
    { get: () => undefined } as unknown as ConfigService,
  );
  const context = {
    switchToHttp: () => ({
      getRequest: () => request,
      getResponse: () => response,
    }),
  } as unknown as ExecutionContext;
  return {
    promise: guard.canActivate(context),
    request,
    findOne,
    spent,
    headers,
  };
}

describe('ApiKeyGuard', () => {
  it.each([
    ['no header', undefined],
    ['an empty header', '  '],
    ['an unknown key', 'ss_live_unknown'],
    ['a revoked key', 'ss_live_revoked'],
  ])('answers 401 to %s', async (_name, header) => {
    const { promise, request } = run(header);
    await expect(promise).rejects.toBeInstanceOf(UnauthorizedException);
    expect(request).not.toHaveProperty('apiKey');
  });

  it.each([
    ['an active key', 'ss_live_active'],
    ['an active key with spaces around', ' ss_live_active '],
  ])('lets %s through with its record', async (_name, header) => {
    const { promise, request } = run(header);
    await expect(promise).resolves.toBe(true);
    expect(request).toHaveProperty('apiKey.id', 1);
  });

  it.each(['ss_live_unknown', 'ss_live_revoked'])(
    'counts %s against the address',
    async (key) => {
      const { promise, spent } = run(key);
      await expect(promise).rejects.toBeInstanceOf(UnauthorizedException);
      expect(spent).toEqual([
        ['rate_limit:ip:badKey:1.2.3.4', 0],
        ['rate_limit:ip:badKey:1.2.3.4', 1],
      ]);
    },
  );

  it('does not count an active key against the address', async () => {
    const { promise, spent } = run('ss_live_active');
    await promise;
    expect(spent).toEqual([['rate_limit:ip:badKey:1.2.3.4', 0]]);
  });

  it('answers 429 without a database query after too many wrong keys', async () => {
    const { promise, findOne, headers } = run('ss_live_unknown', 0);
    const error = await promise.catch((err: unknown) => err);
    expect((error as HttpException).getStatus()).toBe(429);
    expect(headers['Retry-After']).toBe(7);
    expect(findOne).not.toHaveBeenCalled();
  });
});
