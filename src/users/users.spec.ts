import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { createHash } from 'crypto';
import request from 'supertest';
import { DataSource, FindOperator } from 'typeorm';
import { configureApp } from '../configure-app';
import { REDIS_CLIENT } from '../developers/guards/rate-limit.guard';
import { MailService } from './mail.service';
import { MeController } from './me.controller';
import { UserSession } from './user-session.entity';
import { UserToken } from './user-token.entity';
import { User } from './user.entity';
import { UsersAuthController } from './users-auth.controller';
import { UsersService } from './users.service';

const SITE = 'https://site.test';
const EMAIL = 'player@example.com';
const PASSWORD = 'first-password';
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const sha256 = (code: string) =>
  createHash('sha256').update(code).digest('hex');

type Row = Record<string, unknown>;
type Where = Row | number;

function matches(row: Row, where: Where): boolean {
  if (typeof where === 'number') return row.id === where;
  const matchesValue = (value: unknown, expected: unknown): boolean => {
    if (!(expected instanceof FindOperator)) return value === expected;
    const operand = expected.value as Date | string;
    switch (expected.type) {
      case 'moreThan':
        return (value as Date) > operand;
      case 'lessThan':
        return (value as Date) < operand;
      case 'not':
        return !matchesValue(value, expected.child ?? operand);
      case 'isNull':
        return value === null;
      default:
        throw new Error(`Unknown operator ${expected.type}`);
    }
  };
  return Object.entries(where).every(([key, expected]) =>
    matchesValue(row[key], expected),
  );
}

// The part of EntityManager that the service uses, over arrays
class MemoryDb {
  readonly rows = new Map<unknown, Row[]>();
  readonly manager = this;
  private nextId = 1;

  of(entity: unknown): Row[] {
    if (!this.rows.has(entity)) this.rows.set(entity, []);
    return this.rows.get(entity)!;
  }
  transaction<T>(run: (manager: this) => Promise<T>): Promise<T> {
    return run(this);
  }
  upsert(entity: unknown, values: Row) {
    if (!this.of(entity).some((row) => row.email === values.email)) {
      this.of(entity).push({
        id: this.nextId++,
        password_hash: null,
        email_confirmed_at: null,
        created_at: new Date(),
        ...values,
      });
    }
    return Promise.resolve();
  }
  insert(entity: unknown, values: Row) {
    this.of(entity).push({ created_at: new Date(), ...values });
    return Promise.resolve();
  }
  findOneBy(entity: unknown, where: Where) {
    return Promise.resolve(
      this.of(entity).find((row) => matches(row, where)) ?? null,
    );
  }
  findOneByOrFail(entity: unknown, where: Where) {
    return this.findOneBy(entity, where);
  }
  async findOne(entity: unknown, options: { where: Row; relations?: object }) {
    const row = await this.findOneBy(entity, options.where);
    if (!row || !options.relations) return row;
    return { ...row, user: await this.findOneBy(User, row.user_id as number) };
  }
  countBy(entity: unknown, where: Where) {
    return Promise.resolve(
      this.of(entity).filter((row) => matches(row, where)).length,
    );
  }
  update(entity: unknown, where: Where, values: Row) {
    const found = this.of(entity).filter((row) => matches(row, where));
    found.forEach((row) => Object.assign(row, values));
    return Promise.resolve({ affected: found.length });
  }
  delete(entity: unknown, where: Where) {
    const gone = this.of(entity).filter((row) => matches(row, where));
    this.rows.set(
      entity,
      this.of(entity).filter((row) => !gone.includes(row)),
    );
    return Promise.resolve();
  }
}

describe('accounts', () => {
  let app: NestExpressApplication;
  let db: MemoryDb;
  let settings: Record<string, string | undefined>;
  let fetchMock: jest.SpyInstance;
  let log: jest.SpyInstance;
  let logError: jest.SpyInstance;
  const redis = { eval: jest.fn() };

  beforeEach(async () => {
    db = new MemoryDb();
    settings = {
      RESEND_API_KEY: 'key',
      MAIL_FROM: 'Site <no-reply@site.test>',
      SITE_URL: `${SITE}/`,
    };
    redis.eval.mockReset().mockResolvedValue([1, 4, 0, 1]);
    fetchMock = jest
      .spyOn(global, 'fetch')
      .mockImplementation(() => Promise.resolve(new Response('{}')));
    log = jest.spyOn(Logger.prototype, 'log').mockImplementation();
    logError = jest.spyOn(Logger.prototype, 'error').mockImplementation();

    const module = await Test.createTestingModule({
      controllers: [UsersAuthController, MeController],
      providers: [
        UsersService,
        MailService,
        { provide: DataSource, useValue: db },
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

  afterEach(async () => {
    await app.close();
    jest.restoreAllMocks();
    process.env.NODE_ENV = 'test';
  });

  const send = (method: 'post' | 'delete', path: string, cookie = '') =>
    request(app.getHttpServer())
      [method](path)
      .set('Origin', SITE)
      .set('Cookie', cookie);
  const post = (path: string, body: object = {}, cookie = '') =>
    send('post', path, cookie).send(body);
  const me = (cookie = '') =>
    request(app.getHttpServer()).get('/me').set('Cookie', cookie);

  const letters = () =>
    fetchMock.mock.calls.map(([, init]) => {
      const { to, text } = JSON.parse(
        (init as { body: string }).body,
      ) as Record<string, string>;
      const [, page, code] = /site\.test(\/[\w-]+)#([\w-]+)/.exec(text)!;
      return { to, page, code };
    });
  const lastCode = () => letters().at(-1)!.code;
  const age = (entity: unknown, column: string, ms: number) =>
    db.of(entity).forEach((row) => {
      row[column] = new Date((row[column] as Date).getTime() - ms);
    });

  const signUp = async (email = EMAIL) => {
    await post('/auth/register', { email, password: PASSWORD }).expect(204);
    await post('/auth/confirm', { token: lastCode() }).expect(204);
  };
  const logIn = async (password = PASSWORD) => {
    const res = await post('/auth/login', { email: EMAIL, password });
    expect(res.status).toBe(200);
    return res.headers['set-cookie'][0].split(';')[0];
  };

  it('goes from sign-up to log-out', async () => {
    await post('/auth/register', {
      email: 'Player@Example.com',
      password: PASSWORD,
    }).expect(204);
    expect(letters()).toEqual([
      {
        to: EMAIL,
        page: '/confirm-email',
        code: expect.any(String) as string,
      },
    ]);
    await post('/auth/confirm', { token: lastCode() }).expect(204);
    const cookie = await logIn();
    expect((await me(cookie).expect(200)).body).toEqual({ email: EMAIL });

    const res = await post('/auth/logout', {}, cookie).expect(204);
    expect(res.headers['set-cookie'][0]).toMatch(/^session=;.*1970/);
    await me(cookie).expect(401);
    await post('/auth/logout').expect(204);
  });

  it('sends the letter from the set address, replies go to the contact one', async () => {
    await post('/auth/register', { email: EMAIL, password: PASSWORD });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.resend.com/emails');
    expect(init.headers).toMatchObject({ Authorization: 'Bearer key' });
    expect(JSON.parse(init.body as string)).toMatchObject({
      from: settings.MAIL_FROM,
      to: EMAIL,
      reply_to: 'contact@serverscope.org',
    });
  });

  it.each([
    ['confirm', '/confirm-email', 'Confirm email'],
    ['reset', '/reset-password', 'Set new password'],
  ])(
    'the %s letter has the same link in html and text',
    async (kind, page, button) => {
      await post('/auth/register', { email: EMAIL, password: PASSWORD });
      if (kind === 'reset') await post('/auth/forgot', { email: EMAIL });
      const [, init] = fetchMock.mock.calls.at(-1) as [string, RequestInit];
      const { html, text } = JSON.parse(init.body as string) as Record<
        string,
        string
      >;
      const link = `${SITE}${page}#${lastCode()}`;
      expect(text.match(/https?:\S+/g)).toEqual([link]);
      // the button, the link under it and its visible text; nothing else to load
      expect(html.match(/https?:[^"<\s]+/g)).toEqual([link, link, link]);
      expect(html).toContain(`>${button}</a>`);
      expect(html).toContain(`>${link}</a>`);
      expect(html).not.toMatch(/<img|<style|<link|url\(|undefined/);
    },
  );

  it('stores only hashes of the codes', async () => {
    await signUp();
    const cookie = await logIn();
    expect(db.of(UserToken)[0].token_hash).toBe(sha256(lastCode()));
    expect(db.of(UserSession)[0].token_hash).toBe(
      sha256(cookie.replace('session=', '')),
    );
  });

  describe('log-in', () => {
    it('answers the same for a wrong password and an unknown address', async () => {
      await signUp();
      const wrong = await post('/auth/login', { email: EMAIL, password: 'x' });
      const unknown = await post('/auth/login', {
        email: 'nobody@example.com',
        password: 'x',
      });
      expect(wrong.status).toBe(401);
      expect(wrong.body).toMatchObject({ detail: 'Wrong email or password' });
      expect(unknown.body).toEqual(wrong.body);
    });

    it('waits for the confirmed email, and tells it only to the owner', async () => {
      await post('/auth/register', { email: EMAIL, password: PASSWORD });
      await post('/auth/login', { email: EMAIL, password: 'x' }).expect(401);
      await post('/auth/login', { email: EMAIL, password: PASSWORD }).expect(
        403,
      );
    });

    it('refuses a user without a password', async () => {
      await db.upsert(User, { email: EMAIL, email_confirmed_at: new Date() });
      await post('/auth/login', { email: EMAIL, password: 'x' }).expect(401);
    });
  });

  describe('session cookie', () => {
    it.each([
      ['test', false],
      ['production', true],
    ])('in %s: Secure is %s', async (env, secure) => {
      await signUp();
      process.env.NODE_ENV = env;
      const res = await post('/auth/login', {
        email: EMAIL,
        password: PASSWORD,
      });
      const cookie = res.headers['set-cookie'][0];
      expect(cookie).toContain('HttpOnly');
      expect(cookie).toContain('SameSite=Lax');
      expect(cookie).toContain('Max-Age=2592000');
      expect(cookie.includes('Secure')).toBe(secure);
    });

    it('is prolonged once a day and dies after 30 days', async () => {
      await signUp();
      const cookie = await logIn();
      expect((await me(cookie)).headers['set-cookie']).toBeUndefined();

      age(UserSession, 'expires_at', 2 * DAY);
      const res = await me(cookie).expect(200);
      expect(res.headers['set-cookie'][0]).toContain(cookie);
      expect(
        (db.of(UserSession)[0].expires_at as Date).getTime() - Date.now(),
      ).toBeGreaterThan(29.9 * DAY);

      age(UserSession, 'expires_at', 30 * DAY);
      await me(cookie).expect(401);
    });
  });

  describe('letters', () => {
    it('answers the same for a known and an unknown address', async () => {
      await signUp();
      for (const path of ['/auth/register', '/auth/resend', '/auth/forgot']) {
        for (const email of [EMAIL, `new${path.length}@example.com`]) {
          const res = await post(path, { email, password: PASSWORD });
          expect(res.status).toBe(204);
          expect(res.text).toBe('');
        }
      }
    });

    it('sends nothing to an unknown address, nor a second confirmation', async () => {
      await post('/auth/forgot', { email: EMAIL });
      await post('/auth/resend', { email: EMAIL });
      expect(letters()).toHaveLength(0);
      await signUp();
      await post('/auth/resend', { email: EMAIL });
      expect(letters()).toHaveLength(1);
    });

    it('never changes the password of a taken address on sign-up', async () => {
      await post('/auth/register', { email: EMAIL, password: PASSWORD });
      const [first] = letters();
      await post('/auth/register', { email: EMAIL, password: 'a-stranger' });
      expect(letters()[1].page).toBe('/reset-password');
      await post('/auth/confirm', { token: first.code }).expect(204);
      await logIn();
    });

    it('sends at most 3 per hour to one address, of any kind', async () => {
      await signUp();
      for (let i = 0; i < 4; i++) {
        await post('/auth/forgot', { email: EMAIL }).expect(204);
      }
      expect(letters()).toHaveLength(3);
      age(UserToken, 'created_at', 61 * MINUTE);
      await post('/auth/forgot', { email: EMAIL });
      expect(letters()).toHaveLength(4);
    });

    it.each([
      ['confirm', 24 * 60],
      ['reset', 60],
    ])('the %s link lives %i minutes', async (kind, minutes) => {
      await post('/auth/register', { email: EMAIL, password: PASSWORD });
      if (kind === 'reset') await post('/auth/forgot', { email: EMAIL });
      const body = { token: lastCode(), password: 'second-password' };
      age(UserToken, 'expires_at', (minutes - 1) * MINUTE);
      const [token] = db.of(UserToken).slice(-1);
      expect((token.expires_at as Date) > new Date()).toBe(true);
      age(UserToken, 'expires_at', 2 * MINUTE);
      await post(`/auth/${kind}`, body).expect(410);
    });

    it('a link works once and only for its own purpose', async () => {
      await post('/auth/register', { email: EMAIL, password: PASSWORD });
      const token = lastCode();
      await post('/auth/reset', { token, password: 'second-password' }).expect(
        410,
      );
      await post('/auth/confirm', { token }).expect(204);
      await post('/auth/confirm', { token }).expect(410);
      await post('/auth/confirm', { token: 'unknown' }).expect(410);
    });

    it('a failed letter does not change the answer; the log has no link', async () => {
      fetchMock.mockResolvedValue(new Response('{}', { status: 500 }));
      await post('/auth/register', {
        email: EMAIL,
        password: PASSWORD,
      }).expect(204);
      fetchMock.mockRejectedValue(new Error('timeout'));
      await post('/auth/resend', { email: EMAIL }).expect(204);
      expect(logError.mock.calls).toEqual([
        ['Letter not sent: Resend answered 500'],
        ['Letter not sent: timeout'],
      ]);
    });

    it('without a key prints the letter locally', async () => {
      settings = {};
      await request(app.getHttpServer())
        .post('/auth/register')
        .set('Origin', 'http://localhost:5173')
        .send({ email: EMAIL, password: PASSWORD })
        .expect(204);
      expect(fetchMock).not.toHaveBeenCalled();
      expect(log).toHaveBeenCalledWith(
        expect.stringContaining('http://localhost:5173/confirm-email#'),
      );
      expect(log).not.toHaveBeenCalledWith(expect.stringContaining('<'));
    });

    it.each(['RESEND_API_KEY', 'MAIL_FROM'])(
      'without %s production answers 503 and logs no link',
      async (name) => {
        process.env.NODE_ENV = 'production';
        settings[name] = '';
        for (const path of ['/auth/register', '/auth/resend', '/auth/forgot']) {
          await post(path, { email: EMAIL, password: PASSWORD }).expect(503);
        }
        expect(db.of(User)).toHaveLength(0);
        expect(log).not.toHaveBeenCalledWith(expect.stringContaining('#'));
      },
    );
  });

  describe('password', () => {
    it('reset closes all sessions and cancels other reset links', async () => {
      await signUp();
      const cookie = await logIn();
      await post('/auth/forgot', { email: EMAIL });
      const older = lastCode();
      await post('/auth/forgot', { email: EMAIL });
      await post('/auth/reset', {
        token: lastCode(),
        password: 'second-password',
      }).expect(204);

      await me(cookie).expect(401);
      await post('/auth/reset', {
        token: older,
        password: 'third-password',
      }).expect(410);
      await post('/auth/login', { email: EMAIL, password: PASSWORD }).expect(
        401,
      );
      await logIn('second-password');
    });

    it('reset confirms the email too', async () => {
      await post('/auth/register', { email: EMAIL, password: PASSWORD });
      await post('/auth/forgot', { email: EMAIL });
      await post('/auth/reset', {
        token: lastCode(),
        password: 'new-password',
      });
      await logIn('new-password');
    });

    it('change needs the current one and closes only other sessions', async () => {
      await signUp();
      const other = await logIn();
      const own = await logIn();
      await post(
        '/me/password',
        { currentPassword: 'x', password: 'second-password' },
        own,
      ).expect(403);
      await me(other).expect(200);
      await post(
        '/me/password',
        { currentPassword: PASSWORD, password: 'second-password' },
        own,
      ).expect(204);
      await me(other).expect(401);
      await me(own).expect(200);
      await logIn('second-password');
    });
  });

  it('deletes the account only with the password', async () => {
    await signUp();
    const cookie = await logIn();
    await send('delete', '/me', cookie).send({ password: 'x' }).expect(403);
    expect(db.of(User)).toHaveLength(1);
    const res = await send('delete', '/me', cookie)
      .send({ password: PASSWORD })
      .expect(204);
    expect(res.headers['set-cookie'][0]).toMatch(/^session=;/);
    expect(db.of(User)).toHaveLength(0);
  });

  describe('unconfirmed accounts', () => {
    const old = new Date(Date.now() - 7 * DAY - MINUTE);
    const signUpAnother = () =>
      post('/auth/register', {
        email: 'another@example.com',
        password: PASSWORD,
      }).expect(204);
    const emails = () => db.of(User).map((row) => row.email);

    it('are deleted after 7 days by the next sign-up', async () => {
      await db.upsert(User, { email: 'old@example.com', created_at: old });
      await db.upsert(User, {
        email: 'recent@example.com',
        created_at: new Date(Date.now() - 7 * DAY + MINUTE),
      });
      await signUpAnother();
      expect(emails()).toEqual(['recent@example.com', 'another@example.com']);
    });

    it('never touches a confirmed one or one without an email', async () => {
      await db.upsert(User, {
        email: 'confirmed@example.com',
        created_at: old,
        email_confirmed_at: old,
      });
      await db.upsert(User, { email: null, created_at: old });
      await signUpAnother();
      expect(emails()).toEqual([
        'confirmed@example.com',
        null,
        'another@example.com',
      ]);
    });

    it('lets the same address sign up again as a new one', async () => {
      await db.upsert(User, {
        email: EMAIL,
        password_hash: 'old',
        created_at: old,
      });
      await signUp();
      expect(letters()[0].page).toBe('/confirm-email');
      await logIn();
    });
  });

  describe('every route', () => {
    const CHANGING = [
      ['post', '/auth/register', 'letter'],
      ['post', '/auth/confirm', 'auth'],
      ['post', '/auth/resend', 'letter'],
      ['post', '/auth/login', 'auth'],
      ['post', '/auth/logout', 'site'],
      ['post', '/auth/forgot', 'letter'],
      ['post', '/auth/reset', 'auth'],
      ['post', '/me/password', 'auth'],
      ['delete', '/me', 'auth'],
    ] as const;

    it.each(CHANGING)(
      '%s %s: only from the own site, never cached',
      async (method, path) => {
        for (const origin of [undefined, 'null', 'https://evil.test']) {
          const req = request(app.getHttpServer())[method](path);
          if (origin) void req.set('Origin', origin);
          const res = await req.send({});
          expect(res.status).toBe(403);
          expect(res.headers['cache-control']).toBe('no-store');
          expect(res.headers['access-control-allow-origin']).toBeUndefined();
        }
      },
    );

    it.each(CHANGING)('%s %s spends the right bucket: %s', async (...route) => {
      const [method, path, tier] = route;
      await send(method, path).send({});
      expect(redis.eval).toHaveBeenCalledTimes(1);
      const [[, , key]] = redis.eval.mock.calls as string[][];
      expect(key).toMatch(new RegExp(`^rate_limit:ip:${tier}:`));
    });

    it('gives letters 10 requests and then 1 per hour', async () => {
      await post('/auth/forgot', { email: EMAIL }).expect(204);
      const [[, , , capacity, refillPerSec]] = redis.eval.mock
        .calls as unknown[][];
      expect([capacity, refillPerSec]).toEqual([10, 1 / 3600]);
    });

    it('GET /me is not cached and needs a session', async () => {
      await signUp();
      const guest = await me().expect(401);
      const visitor = await me(await logIn()).expect(200);
      expect(guest.headers['cache-control']).toBe('no-store');
      expect(visitor.headers['cache-control']).toBe('no-store');
      await me('session=unknown').expect(401);
    });

    it.each([
      ['/auth/register', { email: 'x', password: PASSWORD }],
      ['/auth/register', { email: EMAIL, password: 'short' }],
      ['/auth/register', { email: EMAIL, password: 'x'.repeat(65) }],
      ['/auth/register', { email: EMAIL, password: null }],
      ['/auth/login', { email: { a: 1 }, password: PASSWORD }],
      ['/auth/resend', {}],
      ['/auth/forgot', { email: null }],
      ['/auth/confirm', { token: 1 }],
      ['/auth/reset', { token: 'x' }],
    ])('%s rejects %j', async (path, body) => {
      await post(path, body).expect(400);
      expect(db.of(User)).toHaveLength(0);
    });
  });
});
