import {
  INestApplication,
  NotFoundException,
  ValidationPipe,
  VersioningType,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Server as HttpServer } from 'http';
import request from 'supertest';
import { ApiKey } from '../developers/api-key.entity';
import { REDIS_CLIENT } from '../developers/guards/rate-limit.guard';
import { DeveloperGamesController } from '../games/developer-games.controller';
import { GamesController } from '../games/games.controller';
import { GamesService } from '../games/games.service';
import { DeveloperServersController } from '../servers/developer-servers.controller';
import { ServersController } from '../servers/servers.controller';
import { ServersService } from '../servers/servers.service';

describe('data routes', () => {
  let app: INestApplication<HttpServer>;
  const site = { id: 5, notCounted: null };
  const games = {
    findOne: jest.fn().mockResolvedValue(site),
    findByAppid: jest.fn().mockResolvedValue({ id: 5 }),
    findAll: jest.fn().mockResolvedValue({ data: [] }),
    findForecast: jest.fn().mockResolvedValue({ madeAt: null, points: [] }),
    findFlags: jest.fn().mockRejectedValue(new NotFoundException()),
    findChart: jest.fn().mockResolvedValue({ points: [] }),
    findMaps: jest.fn().mockResolvedValue({ from: null, data: [] }),
    findFastGrowing: jest
      .fn()
      .mockResolvedValue({ calculatedAt: null, data: [] }),
    findAllFastGrowing: jest
      .fn()
      .mockResolvedValue({ calculatedAt: null, games: [] }),
    findRegions: jest.fn().mockResolvedValue({ from: null, data: [] }),
  };
  const servers = {
    findOne: jest.fn().mockResolvedValue(site),
    findAll: jest.fn().mockResolvedValue({ data: [site], total: 1 }),
    findInsights: jest.fn().mockResolvedValue({ details: [] }),
    findFilters: jest
      .fn()
      .mockResolvedValue({ regions: [], maps: [], options: [] }),
    findForecast: jest.fn().mockResolvedValue({ madeAt: null, points: [] }),
    findFlags: jest.fn().mockResolvedValue({ from: null, to: null, flags: [] }),
  };
  const cache = new Map<string, string>();
  const get = (url: string, key?: string) => {
    const req = request(app.getHttpServer()).get(url);
    return key ? req.set('X-API-Key', key) : req;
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
        { provide: GamesService, useValue: games },
        { provide: ServersService, useValue: servers },
        // only what the cache needs: without eval the limit does not apply
        {
          provide: REDIS_CLIENT,
          useValue: {
            get: (key: string) => Promise.resolve(cache.get(key) ?? null),
            set: (key: string, body: string) =>
              Promise.resolve(cache.set(key, body)),
          },
        },
        { provide: ConfigService, useValue: { get: () => undefined } },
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
    app.useGlobalPipes(new ValidationPipe({ transform: true }));
    await app.init();
  });

  afterAll(() => app.close());

  it.each([
    '/servers/filters?appid=440',
    '/servers/5/forecast',
    '/servers/5/flags',
    '/games/440/forecast',
    '/games/440/maps',
    '/games/440/regions',
    '/games/440/fast-growing',
    '/games/fast-growing',
  ])('%s is open to the site, and needs a key under /v1', async (url) => {
    await get(url).expect(200);
    await get(`/v1${url}`).expect(401);
    await get(`/v1${url}`, 'key').expect(200);
  });

  it.each(['/v1/games', '/v1/games/440/chart?period=7d'])(
    '%s needs a key',
    async (url) => {
      await get(url).expect(401);
      await get(url, 'key').expect(200);
    },
  );

  it('shows what is not counted to the site only', async () => {
    await get('/games/730').expect(200, site);
    await get('/v1/games/730', 'key').expect(200, { id: 5 });
    await get('/servers/5').expect(200, site);
    await get('/v1/servers/5', 'key').expect(200, { id: 5 });
    const list = '/servers?appid=730&search=a';
    await get(list).expect(200, { data: [site], total: 1 });
    await get(`/v1${list}`, 'key').expect(200, { data: [{ id: 5 }], total: 1 });
  });

  it.each([
    ['maps', games.findMaps],
    ['regions', games.findRegions],
  ])('caches /games/:appid/%s for each period', async (place, find) => {
    find.mockClear();
    const url = `/games/730/${place}?period=`;
    await get(`${url}24h`).expect('X-Cache', 'MISS').expect(200);
    await get(`${url}24h`).expect('X-Cache', 'HIT').expect(200);
    await get(`${url}7d`).expect('X-Cache', 'MISS').expect(200);
    expect(find).toHaveBeenCalledTimes(2);
  });

  it('checks ids and periods, and passes the defaults on', async () => {
    await get('/servers/0/forecast').expect(400);
    await get('/games/abc/flags').expect(400);
    await get('/v1/games/440/chart', 'key').expect(400);
    await get('/v1/games/440/maps?period=90d', 'key').expect(400);
    await get('/games/440/maps?period=90d').expect(400);
    await get('/games/0/regions').expect(400);
    await get('/games/0/fast-growing').expect(400);
    await get('/v1/games/440/maps?limit=101', 'key').expect(400);
    await get('/v1/games/440/maps?limit=5', 'key').expect(200);
    expect(games.findMaps).toHaveBeenLastCalledWith(440, {
      period: '7d',
      limit: 5,
    });
  });

  it.each(['/games/fast-growing', '/v1/games/fast-growing'])(
    '%s is the list of all games, not a game id',
    (url) => get(url, 'key').expect(200, { calculatedAt: null, games: [] }),
  );

  it('checks the filters of the server list', async () => {
    await get('/servers/filters').expect(400);
    await get('/servers?appid=440&region=eu').expect(400);
    await get('/servers?appid=440&options=mode').expect(400);
    await get('/servers?appid=440&options=mode:pve,').expect(400);
    const url = 'servers?appid=440&region=EU&options=mode:pve,clan:4';
    await get(`/${url}`).expect(200);
    await get(`/v1/${url}`, 'key').expect(200);
    expect(servers.findAll).toHaveBeenLastCalledWith(
      expect.objectContaining({ region: 'EU', options: 'mode:pve,clan:4' }),
    );
    servers.findFilters.mockClear();
    await get('/servers/filters?appid=730').expect('X-Cache', 'MISS');
    await get('/servers/filters?appid=730').expect('X-Cache', 'HIT');
    expect(servers.findFilters).toHaveBeenCalledTimes(1);
  });

  it('opens the insights of a server to the site only', async () => {
    const url = '/servers/5/insights';
    await get(url).expect('X-Cache', 'MISS').expect(200);
    await get(url).expect('X-Cache', 'HIT').expect(200);
    expect(servers.findInsights).toHaveBeenCalledTimes(1);
    await get('/servers/0/insights').expect(400);
    await get(`/v1${url}`, 'key').expect(404);
  });

  it('answers 404 for an unknown game', () =>
    get('/games/440/flags').expect(404));
});
