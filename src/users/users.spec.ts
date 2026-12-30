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
import { SocialLoginController } from './social-login.controller';
import { SocialLoginService } from './social-login.service';
import { type Provider, UserLogin } from './user-login.entity';
import { UserSession } from './user-session.entity';
import { UserToken } from './user-token.entity';
import { User } from './user.entity';
import { UsersAuthController } from './users-auth.controller';
import { UsersService } from './users.service';

const SITE = 'https://site.test';
const LOGO = 'https://serverscope.org/logo-email.png';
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
      return this.insert(entity, values);
    }
    return Promise.resolve();
  }
  insert(entity: unknown, values: Row) {
    const row = {
      ...(entity === User && {
        id: this.nextId++,
        password_hash: null,
        email_confirmed_at: null,
      }),
      created_at: new Date(),
      ...values,
    };
    this.of(entity).push(row);
    return Promise.resolve({ identifiers: [row] });
  }
  find(entity: unknown, { where }: { where: Row }) {
    return Promise.resolve(
      this.of(entity).filter((row) => matches(row, where)),
    );
  }
  findBy(entity: unknown, where: Row) {
    return this.find(entity, { where });
  }
  async existsBy(entity: unknown, where: Where) {
    return (await this.countBy(entity, where)) > 0;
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
      GOOGLE_CLIENT_ID: 'google-id',
      GOOGLE_CLIENT_SECRET: 'google-secret',
      DISCORD_CLIENT_ID: 'discord-id',
      DISCORD_CLIENT_SECRET: 'discord-secret',
    };
    redis.eval.mockReset().mockResolvedValue([1, 4, 0, 1]);
    fetchMock = jest
      .spyOn(global, 'fetch')
      .mockImplementation(() => Promise.resolve(new Response('{}')));
    log = jest.spyOn(Logger.prototype, 'log').mockImplementation();
    logError = jest.spyOn(Logger.prototype, 'error').mockImplementation();

    const module = await Test.createTestingModule({
      controllers: [UsersAuthController, SocialLoginController, MeController],
      providers: [
        UsersService,
        SocialLoginService,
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
    // one port for the whole test: otherwise supertest opens a new one for every request
    await app.listen(0);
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
      const [, page, code] = /site\.test(\/[\w-]+)#([\w-]+)/.exec(text) ?? [];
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
    expect((await me(cookie).expect(200)).body).toEqual({
      id: 1,
      email: EMAIL,
      hasPassword: true,
      logins: [],
    });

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
      // the logo, then the button, the link under it and its visible text
      expect(html.match(/https?:[^"<\s]+/g)).toEqual([LOGO, link, link, link]);
      expect(html).toContain(`>${button}</a>`);
      expect(html).toContain(`>${link}</a>`);
      // nothing to load but the logo, whose address is the same for everyone
      expect(html.match(/<img[^>]*>/g)).toEqual([
        expect.stringContaining(`src="${LOGO}" width="48" height="48" alt=""`),
      ]);
      expect(html).not.toMatch(/<style|<link|url\(|undefined/);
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
    for (const body of [{}, { password: null }, { confirm: 'DELETE' }]) {
      await send('delete', '/me', cookie).send(body).expect(400);
    }
    expect(db.of(User)).toHaveLength(1);
    const res = await send('delete', '/me', cookie)
      .send({ password: PASSWORD, confirm: null })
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

  describe('login through another service', () => {
    const STEAM_ID = '76561197960287930';
    const STEAM = 'https://steamcommunity.com/openid/login';
    const FAILED = (provider: Provider) =>
      `${SITE}/login?error=failed&provider=${provider}`;
    type Changes = Record<string, unknown>;

    let warn: jest.SpyInstance;
    let answers: Record<string, () => Response>;
    let nonce: string;
    let claims: Changes; // of the Google ID token
    let discordUser: Changes;

    beforeEach(() => {
      warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
      claims = {};
      discordUser = {};
      answers = {
        'https://oauth2.googleapis.com/token': () => {
          const payload = {
            iss: 'https://accounts.google.com',
            aud: 'google-id',
            exp: Date.now() / 1000 + 3600,
            nonce,
            sub: 'g1',
            email: 'Player@Example.com',
            email_verified: true,
            ...claims,
          };
          const body = Buffer.from(JSON.stringify(payload));
          return Response.json({
            id_token: `x.${body.toString('base64url')}.x`,
          });
        },
        'https://discord.com/api/oauth2/token': () =>
          Response.json({ access_token: 'access' }),
        'https://discord.com/api/v10/users/@me': () =>
          Response.json({
            id: 'd1',
            username: 'player',
            email: EMAIL,
            verified: true,
            ...discordUser,
          }),
        [STEAM]: () => new Response('ns:x\nis_valid:true\n'),
      };
      fetchMock.mockImplementation((url: string) =>
        Promise.resolve(answers[url]?.() ?? new Response('{}')),
      );
    });

    const start = async (provider: Provider, body = {}, session = '') => {
      const res = await post(`/auth/${provider}/start`, body, session).expect(
        200,
      );
      const { url } = res.body as { url: string };
      const cookie = res.headers['set-cookie'][0];
      return { url: new URL(url), cookie, pair: cookie.split(';')[0] };
    };
    const callback = (provider: string, query: Changes, cookie = '') =>
      request(app.getHttpServer())
        .get(`/auth/${provider}/callback`)
        .query(query)
        .set('Cookie', cookie);

    // What the service sends back when the visitor has agreed
    const answerTo = (provider: Provider, url: URL): Changes => {
      const sent = url.searchParams;
      if (provider !== 'steam') {
        nonce = sent.get('nonce') ?? '';
        return {
          code: 'the-code',
          state: sent.get('state'),
          ...(provider === 'discord' && { iss: 'https://discord.com' }),
        };
      }
      const returnTo = sent.get('openid.return_to')!;
      const id = `https://steamcommunity.com/openid/id/${STEAM_ID}`;
      return {
        state: new URL(returnTo).searchParams.get('state'),
        'openid.ns': 'http://specs.openid.net/auth/2.0',
        'openid.mode': 'id_res',
        'openid.op_endpoint': STEAM,
        'openid.claimed_id': id,
        'openid.identity': id,
        'openid.return_to': returnTo,
        'openid.response_nonce': '2026-01-01T00:00:00Zx',
        'openid.assoc_handle': '1234567890',
        'openid.signed':
          'signed,op_endpoint,claimed_id,identity,return_to,response_nonce,assoc_handle',
        'openid.sig': 'sig',
      };
    };
    const comeBack = async (provider: Provider, changes: Changes = {}) => {
      const { url, pair } = await start(provider);
      return callback(
        provider,
        { ...answerTo(provider, url), ...changes },
        pair,
      );
    };
    const sessionOf = (res: { headers: Record<string, unknown> }) =>
      (res.headers['set-cookie'] as string[] | undefined)
        ?.find((cookie) => cookie.startsWith('session='))
        ?.split(';')[0];
    const enter = async (provider: Provider) => {
      const res = await comeBack(provider);
      expect(res.status).toBe(302);
      expect(res.headers.location).toBe(`${SITE}/login`);
      return (await me(sessionOf(res)).expect(200)).body as Changes;
    };
    const expectFailed = (
      res: { status: number; headers: Record<string, unknown> },
      provider: Provider,
    ) => {
      expect(res.status).toBe(302);
      expect(res.headers.location).toBe(FAILED(provider));
      expect(sessionOf(res)).toBeUndefined();
      expect(db.of(UserSession)).toHaveLength(0);
    };

    it.each([
      ['google', 'openid email', 'google-id'],
      ['discord', 'identify email', 'discord-id'],
    ] as const)(
      '%s: sends the visitor with PKCE',
      async (provider, ...rest) => {
        const { url, pair } = await start(provider);
        const [scope, id] = rest;
        const [, state, verifier] = pair.split('.');
        expect(Object.fromEntries(url.searchParams)).toMatchObject({
          client_id: id,
          redirect_uri: `${SITE}/api/auth/${provider}/callback`,
          response_type: 'code',
          scope,
          state,
          code_challenge: createHash('sha256')
            .update(verifier)
            .digest('base64url'),
          code_challenge_method: 'S256',
        });

        await callback(provider, answerTo(provider, url), pair);
        const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
        expect(Object.fromEntries(init.body as URLSearchParams)).toMatchObject({
          code: 'the-code',
          code_verifier: verifier,
        });
      },
    );

    it.each([
      ['test', false],
      ['production', true],
    ])(
      'in %s: the cookie lives 10 minutes, Secure is %s',
      async (env, secure) => {
        process.env.NODE_ENV = env;
        const { cookie } = await start('steam');
        expect(cookie).toContain('HttpOnly');
        expect(cookie).toContain('SameSite=Lax');
        expect(cookie).toContain('Max-Age=600');
        expect(cookie.includes('Secure')).toBe(secure);
      },
    );

    it('creates an account without an email for Steam, once', async () => {
      const first = await enter('steam');
      expect(first).toEqual({
        id: 1,
        email: null,
        hasPassword: false,
        logins: [{ provider: 'steam', label: STEAM_ID }],
      });
      expect(await enter('steam')).toEqual(first);
      expect(db.of(User)).toHaveLength(1);

      const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
      expect(url).toBe(STEAM);
      const sent = init.body as URLSearchParams;
      expect(sent.get('openid.mode')).toBe('check_authentication');
      expect(sent.get('openid.sig')).toBe('sig');
      expect(sent.has('state')).toBe(false);
    });

    it('Google and Discord with one confirmed email open one account', async () => {
      await enter('google');
      expect(await enter('discord')).toEqual({
        id: 1,
        email: EMAIL,
        hasPassword: false,
        logins: [
          { provider: 'google', label: 'Player@Example.com' },
          { provider: 'discord', label: 'player' },
        ],
      });
    });

    it('opens the account that has confirmed the same email, password kept', async () => {
      await signUp();
      expect(await enter('google')).toMatchObject({ id: 1, hasPassword: true });
      await logIn();
    });

    it('takes an unconfirmed account from the one who signed up', async () => {
      await post('/auth/register', { email: EMAIL, password: PASSWORD });
      const confirm = lastCode();
      await post('/auth/forgot', { email: EMAIL });
      const reset = lastCode();

      expect(await enter('google')).toMatchObject({
        id: 1,
        email: EMAIL,
        hasPassword: false,
      });
      await post('/auth/login', { email: EMAIL, password: PASSWORD }).expect(
        401,
      );
      await post('/auth/confirm', { token: confirm }).expect(410);
      await post('/auth/reset', {
        token: reset,
        password: 'a-stranger',
      }).expect(410);
    });

    it.each([
      ['google', () => (claims = { email_verified: false })],
      ['discord', () => (discordUser = { verified: false })],
      ['discord', () => (discordUser = { verified: undefined })],
      ['discord', () => (discordUser = { email: null })],
    ] as const)(
      '%s without a confirmed email gets its own account',
      async (provider, change) => {
        await signUp();
        change();
        expect(await enter(provider)).toMatchObject({ id: 2, email: null });
        expect(await enter(provider)).toMatchObject({ id: 2 });
      },
    );

    it('finds the account by its number there, not by the email', async () => {
      await enter('google');
      claims = { email: 'new@example.com' };
      expect(await enter('google')).toMatchObject({
        id: 1,
        email: EMAIL,
        logins: [{ provider: 'google', label: 'new@example.com' }],
      });
    });

    it('a second Google account with the same email does not replace the first', async () => {
      await enter('google');
      claims = { sub: 'g2' };
      expect(await enter('google')).toMatchObject({ id: 1 });
      expect(db.of(UserLogin).map((row) => row.provider_id)).toEqual(['g1']);
    });

    describe.each(['steam', 'google', 'discord'] as const)('%s', (provider) => {
      it('refuses a state of another browser, and one without a cookie', async () => {
        const stranger = await start(provider);
        const { pair } = await start(provider);
        const query = answerTo(provider, stranger.url);
        expectFailed(await callback(provider, query, pair), provider);
        expectFailed(await callback(provider, query), provider);
        const { state, ...stateless } = query;
        expect(state).toBeDefined();
        expectFailed(await callback(provider, stateless, pair), provider);
        expect(fetchMock).not.toHaveBeenCalled();
      });

      it('refuses the cookie of another service', async () => {
        const { url, pair } = await start(provider);
        const other = provider === 'steam' ? 'google' : 'steam';
        const cookie = pair.replace(`=${provider}.`, `=${other}.`);
        const query = answerTo(provider, url);
        expectFailed(await callback(provider, query, cookie), provider);
      });

      it('tells a refusal from a failure', async () => {
        const { url, pair } = await start(provider);
        const { state } = answerTo(provider, url);
        const refusal =
          provider === 'steam'
            ? { 'openid.mode': 'cancel' }
            : { error: 'access_denied' };
        const res = await callback(provider, { state, ...refusal }, pair);
        expect(res.status).toBe(302);
        expect(res.headers.location).toBe(
          `${SITE}/login?error=cancelled&provider=${provider}`,
        );
        expect(res.headers['set-cookie'][0]).toMatch(/^login=;.*1970/);
        expect(warn).not.toHaveBeenCalled();
      });

      it('fails when the service is down, and logs no code', async () => {
        fetchMock.mockResolvedValue(new Response('{}', { status: 500 }));
        expectFailed(await comeBack(provider), provider);
        fetchMock.mockRejectedValue(new Error('timeout'));
        expectFailed(await comeBack(provider), provider);
        fetchMock.mockImplementation(() => Promise.resolve(new Response('{}')));
        expectFailed(await comeBack(provider), provider);
        expect(warn).toHaveBeenCalledTimes(3);
        expect(JSON.stringify(warn.mock.calls)).not.toMatch(
          /the-code|openid\./,
        );
      });

      it('answers a request over the limit with a page too', async () => {
        const { url, pair } = await start(provider);
        redis.eval.mockResolvedValue([0, 0, 5, 5]);
        const res = await callback(provider, answerTo(provider, url), pair);
        expectFailed(res, provider);
      });
    });

    it.each([
      { iss: 'https://evil.test' },
      { aud: 'another-site' },
      { exp: Date.now() / 1000 - 1 },
      { exp: undefined },
      { nonce: 'another' },
      { sub: undefined },
    ])('refuses a Google token with %j', async (change) => {
      claims = change;
      expectFailed(await comeBack('google'), 'google');
    });

    it.each([undefined, 'https://evil.test'])(
      'refuses a Discord answer from %s',
      async (iss) => {
        expectFailed(await comeBack('discord', { iss }), 'discord');
        expect(fetchMock).not.toHaveBeenCalled();
      },
    );

    it.each<Changes>([
      { 'openid.op_endpoint': 'https://evil.test/openid' },
      { 'openid.return_to': `${SITE}/api/auth/steam/callback?state=x` },
      { 'openid.claimed_id': 'https://evil.test/openid/id/76561197960287930' },
      { 'openid.identity': 'https://steamcommunity.com/openid/id/1' },
      { 'openid.signed': 'signed,op_endpoint,identity,return_to' },
      { 'openid.mode': 'error' },
      { 'openid.ns': 'http://openid.net/signon/1.1' },
      { 'openid.sig': ['a', 'b'] },
    ])('refuses a Steam answer with %j', async (change) => {
      expectFailed(await comeBack('steam', change), 'steam');
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('refuses what Steam does not confirm', async () => {
      answers[STEAM] = () => new Response('ns:x\nis_valid:false\n');
      expectFailed(await comeBack('steam'), 'steam');
    });

    describe('in the account', () => {
      const ACCOUNT = `${SITE}/account`;
      const OTHER = 'other@example.com';

      const logInWith = async (provider: Provider) =>
        sessionOf(await comeBack(provider))!;
      const connect = async (
        provider: Provider,
        session: string,
        sessionThen = session,
      ) => {
        const { url, pair } = await start(provider, { connect: true }, session);
        const query = answerTo(provider, url);
        return callback(provider, query, `${pair}; ${sessionThen}`);
      };
      const disconnect = (provider: string, session: string) =>
        send('delete', `/me/logins/${provider}`, session).send();
      const addEmail = (session: string, email = EMAIL) =>
        post('/me/email', { email }, session);
      const mails = () =>
        fetchMock.mock.calls
          .filter(([url]) => url === 'https://api.resend.com/emails')
          .map(
            ([, init]) =>
              JSON.parse((init as { body: string }).body) as {
                to: string;
                text: string;
                html: string;
              },
          );
      const lastLink = () => /#([\w-]+)/.exec(mails().at(-1)!.text)?.[1];
      const loginsOf = async (session: string) =>
        (
          (await me(session).expect(200)).body as {
            logins: { provider: string }[];
          }
        ).logins.map(({ provider }) => provider);

      it('connects another service to the same account', async () => {
        const session = await logInWith('steam');
        const res = await connect('google', session);
        expect(res.headers.location).toBe(ACCOUNT);
        expect(sessionOf(res)).toBeUndefined();
        expect(await loginsOf(session)).toEqual(['steam', 'google']);
        expect(db.of(User)).toHaveLength(1);
        expect(await enter('google')).toMatchObject({ id: 1, email: null });
      });

      it('connecting the same login again changes nothing', async () => {
        const session = await logInWith('steam');
        expect((await connect('steam', session)).headers.location).toBe(
          ACCOUNT,
        );
        expect(db.of(UserLogin)).toHaveLength(1);
      });

      it('another account of the same service replaces the first', async () => {
        const session = await logInWith('google');
        claims = { sub: 'g2' };
        await connect('google', session);
        expect(db.of(UserLogin).map((row) => row.provider_id)).toEqual(['g2']);
      });

      it('does not take a login from another account', async () => {
        await logInWith('steam');
        const session = await logInWith('google');
        const res = await connect('steam', session);
        expect(res.headers.location).toBe(
          `${ACCOUNT}?error=taken&provider=steam`,
        );
        expect(await loginsOf(session)).toEqual(['google']);
        expect(db.of(User)).toHaveLength(2);
        expect(warn).not.toHaveBeenCalled();
      });

      it('connects only to the visitor who has started it', async () => {
        const first = await logInWith('steam');
        const second = await logInWith('google');
        for (const sessionThen of ['', second]) {
          const res = await connect('discord', first, sessionThen);
          expect(res.headers.location).toBe(
            `${ACCOUNT}?error=failed&provider=discord`,
          );
        }
        expect(db.of(UserLogin)).toHaveLength(2);
      });

      it('comes back to the account after a refusal and over the limit', async () => {
        const session = await logInWith('steam');
        const { url, pair } = await start('google', { connect: true }, session);
        const { state } = answerTo('google', url);
        const query = { state, error: 'access_denied' };
        const cookies = `${pair}; ${session}`;
        const refused = await callback('google', query, cookies);
        expect(refused.headers.location).toBe(
          `${ACCOUNT}?error=cancelled&provider=google`,
        );
        redis.eval.mockResolvedValue([0, 0, 5, 5]);
        const limited = await callback('google', query, cookies);
        expect(limited.headers.location).toBe(
          `${ACCOUNT}?error=failed&provider=google`,
        );
      });

      it('needs a session to connect, and a boolean', async () => {
        const res = await post('/auth/steam/start', { connect: true });
        expect(res.status).toBe(401);
        expect(res.headers['set-cookie']).toBeUndefined();
        await post('/auth/steam/start', { connect: 'yes' }).expect(400);
        await send('post', '/auth/steam/start').expect(200); // no body at all
      });

      it('keeps the only way to log in without an email', async () => {
        const session = await logInWith('steam');
        await disconnect('steam', session).expect(409);
        await disconnect('google', session).expect(204); // was not connected
        expect(await loginsOf(session)).toEqual(['steam']);

        await connect('google', session);
        await disconnect('steam', session).expect(204);
        await disconnect('steam', session).expect(204);
        await disconnect('google', session).expect(409);
        expect(await loginsOf(session)).toEqual(['google']);
      });

      it('with an email any login can be disconnected', async () => {
        const session = await logInWith('google');
        await disconnect('google', session).expect(204);
        expect(await loginsOf(session)).toEqual([]);
        await disconnect('github', session).expect(404);
        await disconnect('google', '').expect(401);
      });

      it('adds an email after the link from the letter', async () => {
        const session = await logInWith('steam');
        await addEmail(session, 'Player@Example.com').expect(204);
        expect(mails()).toHaveLength(1);
        expect(mails()[0]).toMatchObject({ to: EMAIL });
        expect(mails()[0].text).toContain(`${SITE}/confirm-email#`);
        expect((await me(session)).body).toMatchObject({ email: null });

        const token = lastLink();
        await post('/auth/reset', { token, password: PASSWORD }).expect(410);
        await post('/auth/confirm', { token }).expect(204);
        await post('/auth/confirm', { token }).expect(410);
        expect((await me(session)).body).toMatchObject({
          id: 1,
          email: EMAIL,
          hasPassword: false,
        });
        await addEmail(session, OTHER).expect(409);
        expect(mails()).toHaveLength(1);
        await disconnect('steam', session).expect(204);
      });

      it('a taken address gets a letter without a link, the answer is the same', async () => {
        await signUp();
        const session = await logInWith('steam');
        const res = await addEmail(session).expect(204);
        expect(res.text).toBe('');
        const { to, text, html } = mails().at(-1)!;
        expect(to).toBe(EMAIL);
        expect(text).toContain('already belongs to another one');
        for (const body of [text, html.replace(LOGO, '')]) {
          expect(body).not.toMatch(/http|#[\w-]{43}|<a |undefined/);
        }
        expect((await me(session)).body).toMatchObject({ email: null });
      });

      it('the link does not work if the address was taken meanwhile', async () => {
        const session = await logInWith('steam');
        await addEmail(session);
        const token = lastLink();
        await enter('google');
        await post('/auth/confirm', { token }).expect(410);
        expect((await me(session)).body).toMatchObject({ email: null });
        expect(db.of(User)).toHaveLength(2);
      });

      it('only the first of two links adds its address', async () => {
        const session = await logInWith('steam');
        await addEmail(session);
        const first = lastLink();
        await addEmail(session, OTHER);
        await post('/auth/confirm', { token: lastLink() }).expect(204);
        await post('/auth/confirm', { token: first }).expect(410);
        expect((await me(session)).body).toMatchObject({ email: OTHER });
      });

      it('letters about adding an email do not use up those for the password', async () => {
        const session = await logInWith('steam');
        await addEmail(session, 'plaayer@example.com');
        await addEmail(session, 'player@example.con');
        await addEmail(session);
        await post('/auth/confirm', { token: lastLink() }).expect(204);
        await post('/auth/forgot', { email: EMAIL }).expect(204);
        expect(mails()).toHaveLength(4);
        expect(mails()[3].text).toContain(`${SITE}/reset-password#`);
      });

      it('a sign-up that nobody confirmed does not hold the address', async () => {
        await post('/auth/register', { email: EMAIL, password: PASSWORD });
        const session = await logInWith('steam');
        await addEmail(session);
        await post('/auth/confirm', { token: lastLink() }).expect(204);
        expect(db.of(User)).toHaveLength(1);
        expect((await me(session)).body).toMatchObject({ id: 2, email: EMAIL });
        await post('/auth/login', { email: EMAIL, password: PASSWORD }).expect(
          401,
        );
      });

      it.each([
        ['free', false],
        ['taken', true],
      ])(
        'a %s address gets at most 3 per hour, its owner keeps his own',
        async (_, isTaken) => {
          if (isTaken) await signUp();
          const before = mails().length;
          const sessions = [await logInWith('steam')];
          discordUser = { verified: false };
          sessions.push(await logInWith('discord'));
          for (const session of [...sessions, ...sessions]) {
            await addEmail(session).expect(204);
          }
          expect(mails()).toHaveLength(before + 3);
          await addEmail(sessions[0], OTHER).expect(204);
          expect(mails()).toHaveLength(before + 4);
          await post('/auth/forgot', { email: EMAIL });
          expect(mails()).toHaveLength(before + (isTaken ? 5 : 4));
        },
      );

      it('adding an email needs a session, an address and the mail service', async () => {
        await addEmail('').expect(401);
        const session = await logInWith('steam');
        for (const body of [{}, { email: 'x' }, { email: null }]) {
          await post('/me/email', body, session).expect(400);
        }
        process.env.NODE_ENV = 'production';
        settings.RESEND_API_KEY = '';
        await addEmail(session).expect(503);
        expect(db.of(UserToken)).toHaveLength(0);
      });

      it('without a password deletes the account by the word DELETE', async () => {
        const session = await logInWith('steam');
        for (const body of [
          {},
          { confirm: 'delete' },
          { confirm: null },
          { password: 'DELETE' },
        ]) {
          await send('delete', '/me', session).send(body).expect(400);
        }
        expect(db.of(User)).toHaveLength(1);
        const res = await send('delete', '/me', session)
          .send({ confirm: 'DELETE' })
          .expect(204);
        expect(res.headers['set-cookie'][0]).toMatch(/^session=;/);
        expect(db.of(User)).toHaveLength(0);
      });
    });

    it('without its keys only that service answers 503', async () => {
      settings.GOOGLE_CLIENT_SECRET = '';
      await post('/auth/google/start').expect(503);
      await post('/auth/discord/start').expect(200);
      await post('/auth/steam/start').expect(200);
    });

    it('does not know other services', async () => {
      await post('/auth/toString/start').expect(404);
      const res = await callback('github', {}).expect(302);
      expect(res.headers.location).toBe(`${SITE}/login?error=failed`);
    });

    it('the callback spends the site bucket and is never cached', async () => {
      const res = await callback('steam', {});
      expect(res.headers['cache-control']).toBe('no-store');
      const [[, , key]] = redis.eval.mock.calls as string[][];
      expect(key).toMatch(/^rate_limit:ip:site:/);
    });
  });

  describe('every route', () => {
    const CHANGING = [
      ['post', '/auth/steam/start', 'auth'],
      ['post', '/auth/register', 'letter'],
      ['post', '/auth/confirm', 'auth'],
      ['post', '/auth/resend', 'letter'],
      ['post', '/auth/login', 'auth'],
      ['post', '/auth/logout', 'site'],
      ['post', '/auth/forgot', 'letter'],
      ['post', '/auth/reset', 'auth'],
      ['post', '/me/password', 'auth'],
      ['post', '/me/email', 'letter'],
      ['delete', '/me/logins/steam', 'site'],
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
