import { Repository } from 'typeorm';
import { SeriesService } from '../series/series.service';
import { ServerRanking } from './server-ranking.entity';
import { Server } from './servers.entity';
import { ServersService } from './servers.service';

describe('server country', () => {
  const rows = [
    { id: 1, ip: '8.8.8.8' },
    { id: 2, ip: '169.254.10.20' },
  ];
  const builder: Record<string, jest.Mock> = {
    getManyAndCount: jest.fn().mockResolvedValue([rows, 2]),
    getOne: jest.fn().mockResolvedValue(rows[0]),
  };
  for (const name of [
    'select',
    'where',
    'andWhere',
    'orderBy',
    'addOrderBy',
    'skip',
    'take',
  ]) {
    builder[name] = jest.fn().mockReturnValue(builder);
  }
  const service = new ServersService(
    { createQueryBuilder: () => builder } as unknown as Repository<Server>,
    {
      query: jest.fn().mockResolvedValue([]),
    } as unknown as Repository<ServerRanking>,
    {} as SeriesService,
  );

  it('is in the list, null for a relay address', async () => {
    const { data } = await service.findAll({ appid: 440 });
    expect(data).toMatchObject([
      { id: 1, country: 'US' },
      { id: 2, country: null },
    ]);
  });

  it('is in a single server', async () => {
    expect(await service.findOne(1)).toMatchObject({ id: 1, country: 'US' });
  });
});
