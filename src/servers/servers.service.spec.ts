import { Repository } from 'typeorm';
import { QueryServersDto } from './dto/query-servers.dto';
import { FarmsService } from '../farms/farms.service';
import { SeriesService } from '../series/series.service';
import { ServerRanking } from './server-ranking.entity';
import { Server } from './servers.entity';
import { ServersService } from './servers.service';

const findAddresses = jest.fn().mockResolvedValue([]);
const findNotCounted = jest.fn().mockResolvedValue(null);
const farms = { findAddresses, findNotCounted } as unknown as FarmsService;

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
    'addOrderBy',
    'setParameter',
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
    farms,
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
    'addOrderBy',
    'setParameter',
    'skip',
    'take',
  ]) {
    builder[name] = jest.fn().mockReturnValue(builder);
  }
  const service = new ServersService(
    { createQueryBuilder: () => builder } as unknown as Repository<Server>,
    {} as Repository<ServerRanking>,
    {} as SeriesService,
    farms,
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
    farms,
  );
  const day = "s.day - INTERVAL '1 day' AS time";
  await service.findUptimeChart(1, { period: '7d' });
  expect(query).toHaveBeenLastCalledWith(expect.stringContaining(day), [1]);
  await service.findUptimeChart(1, { period: '24h' });
  expect(query).toHaveBeenLastCalledWith(expect.not.stringContaining(day), [1]);
});

describe('servers of farms', () => {
  const FARM = '192.0.2.10';
  const rows = [
    { id: 1, ip: '192.0.2.1', rank: 7 },
    { id: 2, ip: '192.0.2.2', rank: 0 }, // a copy of another server has no place, but it is counted
    { id: 3, ip: FARM, rank: 3 }, // marked after the last rating
  ];
  const builder: Record<string, jest.Mock> = {
    getManyAndCount: jest.fn().mockResolvedValue([rows, 3]),
    getOne: jest.fn().mockResolvedValue({ ...rows[2], appid: 730 }),
  };
  for (const name of [
    'select',
    'where',
    'andWhere',
    'addOrderBy',
    'setParameter',
    'skip',
    'take',
  ]) {
    builder[name] = jest.fn().mockReturnValue(builder);
  }
  const service = new ServersService(
    { createQueryBuilder: () => builder } as unknown as Repository<Server>,
    {
      query: () => Promise.resolve([]),
    } as unknown as Repository<ServerRanking>,
    {} as SeriesService,
    farms,
  );
  const sqlOf = async (query: Partial<QueryServersDto>) => {
    builder.andWhere.mockClear();
    builder.addOrderBy.mockClear();
    await service.findAll({ appid: 730, ...query });
    const first = (mock: jest.Mock) =>
      (mock.mock.calls as [string][]).map(([sql]) => sql);
    return {
      hidden: first(builder.andWhere).includes('server.ip <> ALL(:farms)'),
      order: first(builder.addOrderBy),
    };
  };
  const last = 'CASE WHEN server.ip = ANY(:farms) THEN 1 ELSE 0 END';
  const unranked = 'CASE WHEN server.rank = 0 THEN 1 ELSE 0 END';

  beforeEach(() => findAddresses.mockResolvedValue([{ appid: 730, ip: FARM }]));
  afterAll(() => findAddresses.mockResolvedValue([]));

  it('are not listed without a search', async () => {
    expect(await sqlOf({})).toEqual({
      hidden: true,
      order: [unranked, 'server.rank', 'server.id'],
    });
    expect((await sqlOf({ search: '' })).hidden).toBe(true);
  });

  it.each([{ search: 'mirage' }, { ip: FARM }])(
    'come last in any order with %j',
    async (query) => {
      expect(await sqlOf(query)).toEqual({
        hidden: false,
        order: [last, unranked, 'server.rank', 'server.id'],
      });
      expect(await sqlOf({ ...query, sortBy: 'players' })).toEqual({
        hidden: false,
        order: [last, 'server.players', 'server.id'],
      });
    },
  );

  it('are marked and have no place, copies are not marked', async () => {
    const { data } = await service.findAll({ appid: 730, search: 'a' });
    expect(data).toMatchObject([
      { id: 1, rank: 7, notCounted: false },
      { id: 2, rank: 0, notCounted: false },
      { id: 3, rank: 0, notCounted: true },
    ]);
  });

  it('are not in the numbers of maps and filters', async () => {
    const query = jest.fn().mockResolvedValue([]);
    const counts = new ServersService(
      { query } as unknown as Repository<Server>,
      {} as Repository<ServerRanking>,
      {} as SeriesService,
      farms,
    );
    await counts.findMaps({ appid: 730 });
    expect(query).toHaveBeenLastCalledWith(
      expect.stringContaining('ip <> ALL($3::text[])'),
      [730, 100, [FARM]],
    );
    await counts.findFilters({ appid: 730 });
    expect(query).toHaveBeenLastCalledWith(
      expect.stringContaining('ip <> ALL($2::text[])'),
      [730, [FARM]],
    );
  });

  it('servers by ids: online ones by place, then offline ones, a farm only in its own game', async () => {
    const row = (id: number, rank: number, isOnline: boolean, more = {}) => ({
      ...{ id, rank, isOnline, ip: '192.0.2.1', appid: 730 },
      ...more,
    });
    const where = jest.fn().mockReturnThis();
    const byIds = new ServersService(
      {
        createQueryBuilder: () => ({
          select: jest.fn().mockReturnThis(),
          where,
          getMany: () =>
            Promise.resolve([
              row(1, 2, false),
              row(2, 0, false),
              row(3, 0, true),
              row(4, 9, true),
              row(5, 1, true, { ip: FARM }),
              row(6, 5, true, { ip: FARM, appid: 440 }),
              row(7, 0, true),
            ]),
        }),
      } as unknown as Repository<Server>,
      {
        query: () => Promise.resolve([]),
      } as unknown as Repository<ServerRanking>,
      {} as SeriesService,
      farms,
    );
    const items = await byIds.findByIds([1, 2]);
    expect(items.map((s) => s.id)).toEqual([6, 4, 3, 5, 7, 1, 2]);
    expect(items[3]).toMatchObject({ id: 5, rank: 0, notCounted: true });
    expect(items[0]).toMatchObject({ rank: 5, notCounted: false });
    // nothing else limits the rows: no age, no farms
    expect(where.mock.calls).toEqual([
      ['server.id = ANY(:ids)', { ids: [1, 2] }],
    ]);
  });

  it('say why on the page of the server', async () => {
    const notCounted = { reason: 'text' };
    findNotCounted.mockResolvedValueOnce(notCounted);
    expect(await service.findOne(3)).toMatchObject({ rank: 0, notCounted });
    expect(findNotCounted).toHaveBeenCalledWith(730, FARM);
    expect(await service.findOne(3)).toMatchObject({
      rank: 3,
      notCounted: null,
    });
  });
});
