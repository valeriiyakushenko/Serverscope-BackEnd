import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { createHash } from 'crypto';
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

function run(header?: string | string[]) {
  const request: Record<string, unknown> = {
    ip: '1.2.3.4',
    headers: header === undefined ? {} : { 'x-api-key': header },
  };
  const findOne = jest.fn(({ where }: { where: { key_hash: string } }) =>
    Promise.resolve(rows.find((r) => r.key_hash === where.key_hash) ?? null),
  );
  const guard = new ApiKeyGuard({ findOne } as unknown as Repository<ApiKey>);
  const context = {
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
  return { promise: guard.canActivate(context), request, findOne };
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
});
