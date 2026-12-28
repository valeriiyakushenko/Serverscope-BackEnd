import { ConfigService } from '@nestjs/config';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { configureApp } from '../configure-app';
import { REDIS_CLIENT } from '../developers/guards/rate-limit.guard';
import { Server } from '../servers/servers.entity';
import { ServersService } from '../servers/servers.service';
import { FavoritesController } from './favorites.controller';
import { FavoritesService } from './favorites.service';
import { UsersService } from './users.service';

const SITE = 'https://site.test';
const NO_SERVER = 404404;

interface Favorite {
  user_id: number;
  server_id: number;
}

describe('favorites', () => {
  let app: NestExpressApplication;
  let rows: Favorite[];
  const redis = { eval: jest.fn(), get: jest.fn() };
  const find = (where: Partial<Favorite>) =>
    rows.filter((row) =>
      Object.entries(where).every(([key, value]) => row[key] === value),
    );
  const manager = {
    findBy: (_: unknown, where: Partial<Favorite>) =>
      Promise.resolve(find(where)),
    existsBy: (entity: unknown, where: Partial<Favorite> & { id?: number }) =>
      Promise.resolve(
        entity === Server ? where.id !== NO_SERVER : find(where).length > 0,
      ),
    countBy: (_: unknown, where: Partial<Favorite>) =>
      Promise.resolve(find(where).length),
    findOne: jest.fn().mockResolvedValue({}),
    insert: (_: unknown, row: Favorite) => Promise.resolve(rows.push(row)),
    delete: (_: unknown, where: Partial<Favorite>) => {
      const gone = find(where);
      rows = rows.filter((row) => !gone.includes(row));
      return Promise.resolve();
    },
  };

  beforeEach(async () => {
    rows = [];
    redis.eval.mockReset().mockResolvedValue([1, 299, 0, 1]);
    const module = await Test.createTestingModule({
      controllers: [FavoritesController],
      providers: [
        FavoritesService,
        {
          provide: DataSource,
          useValue: {
            manager,
            transaction: (run: (m: typeof manager) => unknown) => run(manager),
          },
        },
        {
          provide: ServersService,
          useValue: { findByIds: (ids: number[]) => Promise.resolve(ids) },
        },
        {
          // the cookie "user1" is a session of user 1
          provide: UsersService,
          useValue: {
            findSession: (code: string) => {
              const id = Number(/^user(\d)$/.exec(code)?.[1]);
              return Promise.resolve(id ? { user: { id } } : null);
            },
          },
        },
        { provide: REDIS_CLIENT, useValue: redis },
        {
          provide: ConfigService,
          useValue: {
            get: (name: string) => (name === 'SITE_URL' ? SITE : undefined),
          },
        },
      ],
    }).compile();
    app = module.createNestApplication<NestExpressApplication>();
    configureApp(app);
    await app.init();
  });

  afterEach(() => app.close());

  const send = (
    method: 'get' | 'put' | 'delete',
    path: string | number = '',
    user = 'user1',
  ) =>
    request(app.getHttpServer())
      [method](`/me/favorites${path === '' ? '' : `/${path}`}`)
      .set('Origin', SITE)
      .set('Cookie', `session=${user}`);
  const listOf = async (user: string) =>
    (await send('get', '', user).expect(200)).body as number[];

  it('adds and removes; a repeat is not an error', async () => {
    expect(await listOf('user1')).toEqual([]);
    await send('put', 5).expect(204);
    await send('put', 5).expect(204);
    expect(await listOf('user1')).toEqual([5]);
    await send('delete', 5).expect(204);
    await send('delete', 5).expect(204);
    expect(await listOf('user1')).toEqual([]);
  });

  it("does not show or change another visitor's servers", async () => {
    await send('put', 5, 'user1').expect(204);
    expect(await listOf('user2')).toEqual([]);
    await send('delete', 5, 'user2').expect(204);
    expect(await listOf('user1')).toEqual([5]);
  });

  it('holds 100 servers per visitor', async () => {
    rows = Array.from({ length: 99 }, (_, i) => ({
      user_id: 1,
      server_id: i + 1,
    }));
    await send('put', 100).expect(204);
    const res = await send('put', 101).expect(409);
    expect(res.body).toMatchObject({
      status: 409,
      detail: 'You can have up to 100 favorite servers',
    });
    await send('put', 100).expect(204); // a repeat at the limit
    await send('put', 101, 'user2').expect(204);
    await send('delete', 1).expect(204);
    await send('put', 101).expect(204);
    expect(rows.filter((row) => row.user_id === 1)).toHaveLength(100);
  });

  it('answers 404 to an unknown server and 400 to a wrong id', async () => {
    await send('put', NO_SERVER).expect(404);
    for (const id of ['x', 0, -1, 2147483648]) {
      await send('put', id).expect(400);
      await send('delete', id).expect(400);
    }
    expect(rows).toEqual([]);
  });

  it('needs a session', async () => {
    await send('get', '', 'unknown').expect(401);
    await send('put', 5, 'unknown').expect(401);
    await send('delete', 5, 'unknown').expect(401);
    expect(rows).toEqual([]);
  });

  it('is changed only from the own site, and is never cached', async () => {
    for (const method of ['put', 'delete'] as const) {
      await send(method, 5).set('Origin', 'https://evil.test').expect(403);
    }
    const res = await send('get').expect(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['x-cache']).toBeUndefined();
    expect(redis.get).not.toHaveBeenCalled();
  });
});
