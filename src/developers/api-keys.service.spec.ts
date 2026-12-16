import { ConflictException } from '@nestjs/common';
import { Repository } from 'typeorm';
import { ApiKey } from './api-key.entity';
import { ApiKeysService } from './api-keys.service';

type Where = { id?: number; developer: { id: number }; is_revoked?: boolean };

function createService() {
  const rows: ApiKey[] = [];
  const matches = (where: Where) => (row: ApiKey) =>
    row.developer.id === where.developer.id &&
    (where.id === undefined || row.id === where.id) &&
    (where.is_revoked === undefined || row.is_revoked === where.is_revoked);
  const repository = {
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
  return new ApiKeysService(repository as unknown as Repository<ApiKey>);
}

describe('ApiKeysService', () => {
  it('refuses a sixth active key until one is revoked', async () => {
    const service = createService();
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
});
