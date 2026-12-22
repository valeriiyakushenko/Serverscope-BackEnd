import { Repository } from 'typeorm';
import { SeriesService } from '../series/series.service';
import { ServerRanking } from './server-ranking.entity';
import { Server } from './servers.entity';
import { ServersService } from './servers.service';

describe('server fields added to the row', () => {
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
  const rankingQuery = jest.fn().mockResolvedValue([]);
  const service = new ServersService(
    { createQueryBuilder: () => builder } as unknown as Repository<Server>,
    { query: rankingQuery } as unknown as Repository<ServerRanking>,
    {} as SeriesService,
  );

  it('country is in the list, null for a relay address', async () => {
    const { data } = await service.findAll({ appid: 440 });
    expect(data).toMatchObject([
      { id: 1, country: 'US' },
      { id: 2, country: null },
    ]);
  });

  it('country is in a single server', async () => {
    expect(await service.findOne(1)).toMatchObject({ id: 1, country: 'US' });
  });

  it('popularity and stability come only from a ranking of the last 36 hours', async () => {
    const stats = { popularity: 80, stability: 0.9 };
    rankingQuery.mockClear();
    rankingQuery.mockResolvedValueOnce([{ server_id: 1, ...stats }]);

    const { data } = await service.findAll({ appid: 440 });
    expect(data).toMatchObject([
      { id: 1, ...stats },
      { id: 2, popularity: 0, stability: 0 },
    ]);
    expect(await service.findOne(1)).toMatchObject({
      popularity: 0,
      stability: 0,
    });

    expect(rankingQuery).toHaveBeenCalledTimes(2);
    for (const [sql] of rankingQuery.mock.calls as [string][]) {
      expect(sql).toContain("calculated_at >= NOW() - INTERVAL '36 hours'");
    }
  });
});
