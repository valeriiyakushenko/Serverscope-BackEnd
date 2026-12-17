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
  const games = {
    findAll: jest.fn().mockResolvedValue({ data: [] }),
    findForecast: jest.fn().mockResolvedValue({ madeAt: null, points: [] }),
    findFlags: jest.fn().mockRejectedValue(new NotFoundException()),
    findChart: jest.fn().mockResolvedValue({ points: [] }),
    findMaps: jest.fn().mockResolvedValue({ from: null, data: [] }),
    findRegions: jest.fn().mockResolvedValue({ from: null, data: [] }),
  };
  const servers = {
    findForecast: jest.fn().mockResolvedValue({ madeAt: null, points: [] }),
    findFlags: jest.fn().mockResolvedValue({ from: null, to: null, flags: [] }),
  };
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
        // no Redis: neither the limit nor the cache applies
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
    app.useGlobalPipes(new ValidationPipe({ transform: true }));
    await app.init();
  });

  afterAll(() => app.close());

  it.each(['/servers/5/forecast', '/servers/5/flags', '/games/440/forecast'])(
    '%s is open to the site, and needs a key under /v1',
    async (url) => {
      await get(url).expect(200);
      await get(`/v1${url}`).expect(401);
      await get(`/v1${url}`, 'key').expect(200);
    },
  );

  it.each([
    '/v1/games',
    '/v1/games/440/chart?period=7d',
    '/v1/games/440/maps',
    '/v1/games/440/regions',
  ])('%s needs a key', async (url) => {
    await get(url).expect(401);
    await get(url, 'key').expect(200);
  });

  it('checks ids and periods, and passes the defaults on', async () => {
    await get('/servers/0/forecast').expect(400);
    await get('/games/abc/flags').expect(400);
    await get('/v1/games/440/chart', 'key').expect(400);
    await get('/v1/games/440/maps?period=90d', 'key').expect(400);
    await get('/v1/games/440/maps?limit=101', 'key').expect(400);
    await get('/v1/games/440/maps?limit=5', 'key').expect(200);
    expect(games.findMaps).toHaveBeenLastCalledWith(440, {
      period: '7d',
      limit: 5,
    });
  });

  it('answers 404 for an unknown game', () =>
    get('/games/440/flags').expect(404));
});
