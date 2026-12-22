import { ConflictException, NotFoundException } from '@nestjs/common';
import { Repository } from 'typeorm';
import { Webhook } from '../webhooks/webhook.entity';
import { ApiKey } from './api-key.entity';
import { ApiKeysService } from './api-keys.service';

type Where = { id?: number; developer: { id: number }; is_revoked?: boolean };

function createService() {
  const rows: ApiKey[] = [];
  const deleted: unknown[] = [];
  const manager = {
    update: (_entity: unknown, id: number, change: Partial<ApiKey>) =>
      Promise.resolve(
        Object.assign(rows.find((row) => row.id === id)!, change),
      ),
    delete: (entity: unknown, where: unknown) =>
      Promise.resolve(deleted.push([entity, where])),
  };
  const matches = (where: Where) => (row: ApiKey) =>
    row.developer.id === where.developer.id &&
    (where.id === undefined || row.id === where.id) &&
    (where.is_revoked === undefined || row.is_revoked === where.is_revoked);
  const repository = {
    manager: {
      transaction: (work: (m: typeof manager) => Promise<void>) =>
        work(manager),
    },
    countBy: (where: Where) =>
      Promise.resolve(rows.filter(matches(where)).length),
    findOne: ({ where }: { where: Where }) =>
      Promise.resolve(rows.find(matches(where)) ?? null),
    create: (row: ApiKey) => row,
    save: (row: ApiKey) => {
      if (!row.id) {
        row.id = rows.length + 1;
        rows.push(row);
      }
      return Promise.resolve(row);
    },
  };
  const service = new ApiKeysService(
    repository as unknown as Repository<ApiKey>,
  );
  return { service, deleted };
}

describe('ApiKeysService', () => {
  it('refuses a sixth active key until one is revoked', async () => {
    const { service } = createService();
    const first = await service.createKey(1);
    for (let i = 0; i < 4; i++) await service.createKey(1);

    await expect(service.createKey(1)).rejects.toBeInstanceOf(
      ConflictException,
    );
    await expect(service.createKey(2)).resolves.toHaveProperty('apiKey');

    await service.revokeKey(1, first.id);
    await expect(service.createKey(1)).resolves.toHaveProperty('apiKey');
    await expect(service.createKey(1)).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('deletes the webhooks of a revoked key only', async () => {
    const { service, deleted } = createService();
    const { id } = await service.createKey(1);
    await service.createKey(1);

    await expect(service.revokeKey(2, id)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(deleted).toEqual([]);

    await expect(service.revokeKey(1, id)).resolves.toEqual({
      id,
      isRevoked: true,
    });
    expect(deleted).toEqual([[Webhook, { api_key: { id } }]]);
  });
});
