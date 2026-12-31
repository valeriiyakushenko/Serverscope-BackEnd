import { Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { configureApp } from '../configure-app';
import { REDIS_CLIENT } from '../developers/guards/rate-limit.guard';
import { FarmsService } from '../farms/farms.service';
import { GamesService } from '../games/games.service';
import { ServersService } from '../servers/servers.service';
import { PagesController } from './pages.controller';
import { PagesService } from './pages.service';
import { SearchThresholdService } from './search-threshold.service';

const INDEX =
  '<html><head><title>Home</title></head><body><div id="root"></div></body></html>';
const NOINDEX = '<meta name="robots" content="noindex">';

const rust = { appid: 252490, name: 'Rust', servers: 1, players: 5 };
const server = {
  id: 7,
  appid: 252490,
  ip: '192.0.2.1',
  gamePort: 28015,
  name: '<script>alert(1)</script>',
  map: 'Map',
  rank: 1,
  players: 5,
  maxPlayers: 10,
  notCounted: null,
};
const fullPeriod = Array.from({ length: 14 }, (_, i) => ({
  day: `2026-12-${17 + i}`,
  collections: 96,
}));

describe('pages of the website', () => {
  const games = { findAll: jest.fn(), findByAppid: jest.fn() };
  const servers = {
    findAll: jest.fn(),
    findOne: jest.fn(),
    findInsights: jest.fn(),
  };
  const farms = { findAddresses: jest.fn() };
  const query = jest.fn();
  const redis = { eval: jest.fn(), get: jest.fn(), set: jest.fn() };
  const fetchIndex = jest.fn();
  const settings: Record<string, string> = {
    SITE_URL: 'https://serverscope.org',
    SITE_INTERNAL_URL: 'http://192.0.2.60:8080',
  };
  let app: NestExpressApplication;

  // the period of the game, then the servers that pass
  const threshold = (period: unknown[], passed: number[]) =>
    query.mockImplementation((sql: string) =>
      Promise.resolve(
        sql.includes('storage_state') ? period : passed.map((id) => ({ id })),
      ),
    );

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [PagesController],
      providers: [
        PagesService,
        SearchThresholdService,
        { provide: GamesService, useValue: games },
        { provide: ServersService, useValue: servers },
        { provide: FarmsService, useValue: farms },
        { provide: DataSource, useValue: { query } },
        { provide: REDIS_CLIENT, useValue: redis },
        {
          provide: ConfigService,
          useValue: { get: (name: string) => settings[name] },
        },
      ],
    }).compile();
    app = module.createNestApplication<NestExpressApplication>();
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
    jest.restoreAllMocks();
  });

  beforeEach(() => {
    jest.resetAllMocks();
    jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    jest.spyOn(Logger.prototype, 'error').mockImplementation();
    jest.spyOn(global, 'fetch').mockImplementation(fetchIndex);
    fetchIndex.mockImplementation(() => Promise.resolve(new Response(INDEX)));
    redis.eval.mockResolvedValue([1, 10, 0, 1]);
    redis.get.mockResolvedValue(null);
    redis.set.mockResolvedValue('OK');
    games.findAll.mockResolvedValue({ data: [rust] });
    games.findByAppid.mockResolvedValue(rust);
    servers.findAll.mockResolvedValue({ data: [server] });
    servers.findOne.mockResolvedValue(server);
    servers.findInsights.mockResolvedValue({
      passport: { average7d: 4, record: null },
    });
    farms.findAddresses.mockResolvedValue([]);
    threshold(fullPeriod, [7]);
  });

  const get = (path: string) => request(app.getHttpServer()).get(path);

  it.each([
    ['/pages', 'https://serverscope.org/', 'Popular Games'],
    ['/pages/games', 'https://serverscope.org/games', 'Find your perfect'],
    [
      '/pages/games/252490?page=2',
      'https://serverscope.org/games/252490',
      'Rust Game Servers',
    ],
    [
      '/pages/servers/7/',
      'https://serverscope.org/servers/7',
      '<dt>Rank</dt><dd>#1</dd>',
    ],
  ])('%s has its text and address', async (path, canonical, text) => {
    const res = await get(path);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('text/html; charset=utf-8');
    expect(res.headers['cache-control']).toBe('no-cache');
    expect(res.text).toContain(`<link rel="canonical" href="${canonical}">`);
    expect(res.text).toContain(text);
    expect(res.text).not.toContain('<script');
    expect(res.text).not.toContain(NOINDEX);
    expect(fetchIndex).toHaveBeenCalledWith(
      'http://192.0.2.60:8080/index.html',
      expect.anything(),
    );
  });

  it.each(['abc', '0', '-1', '1.5', '99999999999', '%00'])(
    'the id %s is a 404 with the page of the website',
    async (id) => {
      for (const kind of ['games', 'servers']) {
        const res = await get(`/pages/${kind}/${id}`);
        expect(res.status).toBe(404);
        expect(res.text).toContain('not found | Serverscope</title>');
        expect(res.text).toContain(NOINDEX);
        expect(res.text).toContain('<body><div id="root"></div></body>');
      }
      expect(games.findByAppid).not.toHaveBeenCalled();
      expect(servers.findOne).not.toHaveBeenCalled();
    },
  );

  it('an unknown game and server are a 404 that is not cached', async () => {
    games.findByAppid.mockRejectedValue(new NotFoundException());
    servers.findOne.mockRejectedValue(new NotFoundException());
    expect((await get('/pages/games/5')).status).toBe(404);
    expect((await get('/pages/servers/5')).status).toBe(404);
    expect(redis.set).not.toHaveBeenCalled();
  });

  describe('noindex', () => {
    it('is on a server that fails the threshold', async () => {
      threshold(fullPeriod, []);
      expect((await get('/pages/servers/7')).text).toContain(NOINDEX);
    });

    it('is not there when the game has too few collected days', async () => {
      threshold(fullPeriod.slice(1), []);
      const res = await get('/pages/servers/7');
      expect(res.status).toBe(200);
      expect(res.text).not.toContain(NOINDEX);
    });

    it.each([
      ['the threshold', () => query.mockRejectedValue(new Error('down'))],
      ['farms', () => farms.findAddresses.mockRejectedValue(new Error('down'))],
      ['the server', () => servers.findOne.mockRejectedValue(new Error('x'))],
    ])('a failure of %s is a 500, not noindex', async (_, fail) => {
      fail();
      const res = await get('/pages/servers/7');
      expect(res.status).toBe(500);
      expect(res.text).not.toContain('noindex');
      expect(redis.set).not.toHaveBeenCalled();
    });
  });

  it('a server whose game is missing is a failure, not a 404', async () => {
    games.findAll.mockResolvedValue({ data: [] });
    expect((await get('/pages/servers/7')).status).toBe(500);
  });

  it('is 429 over the limit', async () => {
    redis.eval.mockResolvedValue([0, 0, 5, 30]);
    expect((await get('/pages/servers/7')).status).toBe(429);
  });

  it.each([
    ['no answer', () => Promise.reject(new Error('refused'))],
    ['502', () => Promise.resolve(new Response('', { status: 502 }))],
    ['another page', () => Promise.resolve(new Response('<html></html>'))],
  ])('is 503 when index.html is %s', async (_, answer) => {
    fetchIndex.mockImplementation(answer);
    expect((await get('/pages')).status).toBe(503);
    // also for a page that does not exist: the website shows its error itself
    expect((await get('/pages/servers/abc')).status).toBe(503);
  });

  it('caches the text by the path, but always asks for index.html', async () => {
    await get('/pages/games/252490?a=1');
    const [key, text] = redis.set.mock.calls[0] as [string, string];
    expect(key).toBe('cache:page:/games/252490');
    redis.get.mockResolvedValue(text);
    const res = await get('/pages/games/252490?a=2');
    expect(res.text).toContain('Rust Game Servers');
    expect(games.findByAppid).toHaveBeenCalledTimes(1);
    expect(fetchIndex).toHaveBeenCalledTimes(2);
  });

  it('works without Redis', async () => {
    for (const command of [redis.eval, redis.get, redis.set]) {
      command.mockRejectedValue(new Error('down'));
    }
    expect((await get('/pages/games')).status).toBe(200);
  });

  it('the sitemap has the pages, the games and the best servers', async () => {
    threshold(fullPeriod, [7, 9]);
    const res = await get('/pages/sitemap.xml');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('application/xml; charset=utf-8');
    expect(res.text.match(/(?<=<loc>https:\/\/serverscope\.org).*?(?=<)/g)) //
      .toEqual([
        '/',
        '/games',
        '/charts',
        '/games/252490',
        '/servers/7',
        '/servers/9',
      ]);
  });
});
