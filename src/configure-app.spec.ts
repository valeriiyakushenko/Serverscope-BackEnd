import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import request from 'supertest';
import { configureApp } from './configure-app';
import { ApiKey } from './developers/api-key.entity';
import { REDIS_CLIENT } from './developers/guards/rate-limit.guard';
import { GamesController } from './games/games.controller';
import { GamesService } from './games/games.service';
import { ServersController } from './servers/servers.controller';
import { ServersService } from './servers/servers.service';

describe('HTTP setup', () => {
  const findAll = jest.fn();
  const redis = { eval: jest.fn(), get: jest.fn() };
  const findKey = jest.fn();
  let app: NestExpressApplication;
  let logError: jest.SpyInstance;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [GamesController, ServersController],
      providers: [
        { provide: GamesService, useValue: { findAll } },
        { provide: ServersService, useValue: { findAll } },
        { provide: REDIS_CLIENT, useValue: redis },
        {
          provide: getRepositoryToken(ApiKey),
          useValue: { findOne: findKey },
        },
        { provide: ConfigService, useValue: { get: () => 'false' } },
      ],
    }).compile();
    app = module.createNestApplication<NestExpressApplication>();
    configureApp(app);
    await app.init();
  });

  afterAll(() => app.close());

  beforeEach(() => {
    jest.resetAllMocks();
    logError = jest.spyOn(Logger.prototype, 'error').mockImplementation();
    findAll.mockResolvedValue({ data: [] });
    redis.eval.mockResolvedValue([1, 10, 0, 1]);
    findKey.mockResolvedValue({ tariff: 'free', developer: { id: 1 } });
  });

  const get = (path: string) => request(app.getHttpServer()).get(path);

  describe('filters', () => {
    it.each([
      '/games?search=%00',
      '/servers?appid=730&search=a%00b',
      '/servers?appid=730&ip=%00',
      '/servers?appid=730&map=%00',
      `/servers?appid=730&search=${'a'.repeat(129)}`,
    ])('rejects %s before the database', async (path) => {
      const res = await get(path);
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({ status: 400, instance: path });
      expect(findAll).not.toHaveBeenCalled();
    });

    it('accepts an ordinary search', async () => {
      const path =
        '/servers?appid=730&search=%D1%82%25_&map=de_dust2&ip=1.2.3.4';
      expect((await get(path)).status).toBe(200);
    });
  });

  describe('errors', () => {
    it('hides an unexpected error behind the common shape and logs it', async () => {
      findAll.mockRejectedValue(new Error('secret SQL'));
      const res = await get('/servers?appid=730');
      expect(res.status).toBe(500);
      expect(res.body).toEqual({
        type: 'about:blank',
        title: 'Internal server error',
        status: 500,
        detail: 'Internal server error',
        instance: '/servers?appid=730',
      });
      expect(logError).toHaveBeenCalledWith(
        'GET /servers?appid=730',
        expect.stringContaining('secret SQL'),
      );
    });

    it('keeps 413 of a too large body', async () => {
      const res = await request(app.getHttpServer())
        .post('/v1/servers')
        .send({ text: 'a'.repeat(200_000) });
      expect(res.status).toBe(413);
      expect(res.body).toMatchObject({ type: 'about:blank', status: 413 });
    });
  });
});
