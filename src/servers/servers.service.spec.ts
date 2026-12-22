import { Repository } from 'typeorm';
import { QueryServersDto } from './dto/query-servers.dto';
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

describe('region and options in the list', () => {
  const rows = [
    { id: 1, ip: '8.8.8.8', tags: 'v2638,^w,^p' },
    { id: 2, ip: '8.8.4.4', tags: 'v2638,^m,^p' },
    { id: 3, ip: '77.88.8.8', tags: 'v2638,^w,^p' },
  ];
  const builder: Record<string, jest.Mock> = {
    getRawMany: jest.fn().mockResolvedValue(rows),
    getManyAndCount: jest.fn().mockResolvedValue([[], 0]),
  };
  for (const name of [
    'clone',
    'select',
    'addSelect',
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
    {} as Repository<ServerRanking>,
    {} as SeriesService,
  );
  const idsOf = async (query: Partial<QueryServersDto>) => {
    builder.andWhere.mockClear();
    await service.findAll({ appid: 252490, ...query });
    return (builder.andWhere.mock.calls as [string, { ids?: number[] }][])
      .filter(([sql]) => sql.includes('server.id'))
      .map(([, params]) => params.ids);
  };

  it('keeps the servers that match both', async () => {
    expect(await idsOf({ region: 'NA' })).toEqual([[1, 2]]);
    expect(await idsOf({ options: 'wipe:weekly' })).toEqual([[1, 3]]);
    expect(
      await idsOf({ region: 'NA', options: 'wipe:weekly,mode:pve' }),
    ).toEqual([[1]]);
    expect(await idsOf({ region: 'AF' })).toEqual([[]]);
  });

  it('reads no extra rows without them', async () => {
    builder.getRawMany.mockClear();
    expect(await idsOf({ map: 'Barren' })).toEqual([]);
    expect(builder.getRawMany).not.toHaveBeenCalled();
  });
});

it('daily uptime is dated by the day it is for, not by the day of its calculation', async () => {
  const query = jest.fn().mockResolvedValue([]);
  const service = new ServersService(
    { existsBy: () => Promise.resolve(true) } as unknown as Repository<Server>,
    { query } as unknown as Repository<ServerRanking>,
    {} as SeriesService,
  );
  const day = "s.day - INTERVAL '1 day' AS time";
  await service.findUptimeChart(1, { period: '7d' });
  expect(query).toHaveBeenLastCalledWith(expect.stringContaining(day), [1]);
  await service.findUptimeChart(1, { period: '24h' });
  expect(query).toHaveBeenLastCalledWith(expect.not.stringContaining(day), [1]);
});
