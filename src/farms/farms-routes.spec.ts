import { INestApplication, VersioningType } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Server as HttpServer } from 'http';
import request from 'supertest';
import { DataSource, QueryFailedError } from 'typeorm';
import { ApiKey } from '../developers/api-key.entity';
import { REDIS_CLIENT } from '../developers/guards/rate-limit.guard';
import { DeveloperGamesController } from '../games/developer-games.controller';
import { GamesController } from '../games/games.controller';
import { Game } from '../games/games.entity';
import { GamesService } from '../games/games.service';
import { SeriesService } from '../series/series.service';
import { DeveloperServersController } from '../servers/developer-servers.controller';
import { ServerRanking } from '../servers/server-ranking.entity';
import { ServersController } from '../servers/servers.controller';
import { Server } from '../servers/servers.entity';
import { ServersService } from '../servers/servers.service';
import { FarmsService } from './farms.service';

const FARM = '192.0.2.10';
const DAY_MS = 24 * 3_600_000;

// The real controllers and services; only the database is replaced
describe.each([
  ['the site', ''],
  ['/v1', '/v1'],
])('notCounted for %s', (_, prefix) => {
  let app: INestApplication<HttpServer>;
  const until = new Date(Date.now() + 5 * DAY_MS);
  const mark = {
    appid: 730,
    ip: FARM,
    startedAt: new Date('2026-12-21T00:00:00Z'),
    until,
    reason: 'many',
    slots: 1,
    serversSum: 188,
    playersSum: 9400,
    playersMax: 64,
  };
  const rows = [
    { id: 1, appid: 730, ip: '192.0.2.1', rank: 7 },
    { id: 2, appid: 730, ip: FARM, rank: 3 },
  ];
  const farmQuery = jest.fn();
  let opened = rows[0];

  const builder: Record<string, jest.Mock> = {
    getManyAndCount: jest.fn().mockResolvedValue([rows, 2]),
    getOne: jest.fn(() => Promise.resolve(opened)),
  };
  for (const name of [
    'select',
    'where',
    'andWhere',
    'addOrderBy',
    'orderBy',
    'setParameter',
    'skip',
    'take',
  ]) {
    builder[name] = jest.fn().mockReturnValue(builder);
  }

  const get = async (url: string): Promise<Record<string, any>> => {
    const response = await request(app.getHttpServer())
      .get(`${prefix}${url}`)
      .set('X-API-Key', 'key')
      .expect(200);
    return response.body as Record<string, any>;
  };

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [
        GamesController,
        DeveloperGamesController,
        ServersController,
        DeveloperServersController,
      ],
      providers: [
        GamesService,
        ServersService,
        FarmsService,
        { provide: SeriesService, useValue: {} },
        { provide: DataSource, useValue: { query: farmQuery } },
        {
          provide: getRepositoryToken(Game),
          useValue: {
            findOne: () => Promise.resolve({ appid: 730, servers: 9 }),
            createQueryBuilder: () => ({
              ...builder,
              getManyAndCount: () => Promise.resolve([[{ appid: 730 }], 1]),
            }),
          },
        },
        {
          provide: getRepositoryToken(Server),
          useValue: { createQueryBuilder: () => builder },
        },
        {
          provide: getRepositoryToken(ServerRanking),
          useValue: { query: () => Promise.resolve([]) },
        },
        { provide: REDIS_CLIENT, useValue: {} },
        { provide: ConfigService, useValue: { get: () => 'false' } },
        {
          provide: getRepositoryToken(ApiKey),
          useValue: {
            findOne: () =>
              Promise.resolve({
                tariff: 'free',
                is_revoked: false,
                developer: { id: 1 },
              }),
          },
        },
      ],
    }).compile();
    app = module.createNestApplication();
    app.enableVersioning({ type: VersioningType.URI });
    await app.init();
  });

  afterAll(() => app.close());

  it('with a mark', async () => {
    const totals = { servers: 188, players: 9400, atLeast: true };
    farmQuery.mockImplementation((sql: string) =>
      Promise.resolve(sql.includes('farm_marks') ? [mark] : [totals]),
    );
    expect((await get('/servers?appid=730&search=a')).data).toMatchObject([
      { id: 1, rank: 7, notCounted: false },
      { id: 2, rank: 0, notCounted: true },
    ]);
    opened = rows[1];
    expect(await get('/servers/2')).toMatchObject({
      rank: 0,
      notCounted: {
        reason: `188 servers are listed at ${FARM} at the same time, far more than one host of this game usually runs.`,
        since: '2026-12-21T00:00:00.000Z',
        lastSeenAt: new Date(until.getTime() - 7 * DAY_MS).toISOString(),
        until: until.toISOString(),
      },
    });
    expect(await get('/games/730')).toEqual({
      appid: 730,
      servers: 9,
      notCounted: totals,
    });
    // the list of games has no such field
    expect((await get('/games')).data).toEqual([{ appid: 730 }]);
  });

  it.each([
    ['without a mark', () => Promise.resolve([])],
    [
      'without the tables of farms',
      (sql: string) =>
        sql.includes('farm_marks')
          ? Promise.reject(
              new QueryFailedError(
                sql,
                [],
                Object.assign(new Error('no table'), { code: '42P01' }),
              ),
            )
          : Promise.resolve([]),
    ],
  ])('%s', async (_case, answer) => {
    farmQuery.mockImplementation(answer);
    expect((await get('/servers?appid=730&search=a')).data).toMatchObject([
      { id: 1, rank: 7, notCounted: false },
      { id: 2, rank: 3, notCounted: false },
    ]);
    opened = rows[0];
    expect(await get('/servers/1')).toMatchObject({
      rank: 7,
      notCounted: null,
    });
    expect(await get('/games/730')).toHaveProperty('notCounted', null);
  });
});
