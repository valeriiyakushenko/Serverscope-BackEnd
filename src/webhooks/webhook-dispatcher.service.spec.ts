import Redis from 'ioredis';
import { Repository } from 'typeorm';
import { postWebhook } from './webhook-delivery';
import { WebhookDispatcherService } from './webhook-dispatcher.service';
import { Webhook } from './webhook.entity';

jest.mock('./webhook-delivery');
const post = jest.mocked(postWebhook);

const MINUTE = 60_000;
const START = Date.UTC(2026, 11, 16);

// Only the commands the dispatcher uses
function fakeRedis() {
  const values = new Map<string, string>();
  const queue = new Map<string, number>();
  const commands = {
    get: (key: string) => Promise.resolve(values.get(key) ?? null),
    set: (key: string, value: string) => {
      values.set(key, value);
      return commands;
    },
    zadd: (_key: string, score: number, member: string) => {
      queue.set(member, score);
      return commands;
    },
    zrem: (_key: string, member: string) => {
      queue.delete(member);
      return commands;
    },
    zrangebyscore: (_key: string, _min: string, max: number) =>
      Promise.resolve(
        [...queue].filter(([, score]) => score <= max).map(([job]) => job),
      ),
    multi: () => commands,
    exec: () => Promise.resolve([]),
  };
  return { redis: commands as unknown as Redis, values, queue };
}

const event = (id: string, type: string, server_id: number, appid: number) => ({
  id,
  type,
  server_id,
  appid,
  payload: { rank: 3 },
  created_at: new Date(START),
});

function setup(webhook: Partial<Webhook>, events: unknown[]) {
  const hook = {
    id: 7,
    url: 'https://example.com/hook',
    secret: 'whsec_test',
    events: ['server.offline'],
    appid: 730,
    server_id: null,
    ...webhook,
  } as Webhook;
  const repository = {
    query: jest.fn((_sql: string, params?: [string]) =>
      Promise.resolve(
        params
          ? events.filter((e) => Number((e as { id: string }).id) > +params[0])
          : [{ last: '40' }],
      ),
    ),
    findBy: () => Promise.resolve([hook]),
    findOneBy: jest.fn((): Promise<Webhook | null> => Promise.resolve(hook)),
  };
  const fake = fakeRedis();
  const service = new WebhookDispatcherService(
    repository as unknown as Repository<Webhook>,
    fake.redis,
  );
  return { service, repository, ...fake };
}

describe('WebhookDispatcherService', () => {
  let now: number;

  beforeEach(() => {
    now = START;
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    post.mockReset();
  });
  afterEach(() => jest.restoreAllMocks());

  it('starts from the latest event, not from the history', async () => {
    const { service, values } = setup({}, [
      event('40', 'server.offline', 1, 730),
    ]);
    await service.tick();
    await service.tick();
    expect(values.get('webhook:cursor')).toBe('40');
    expect(post).not.toHaveBeenCalled();
  });

  it('delivers only matching events, once', async () => {
    const { service, values, queue } = setup({ server_id: 1 }, [
      event('41', 'server.offline', 1, 730),
      event('42', 'server.online', 1, 730), // not subscribed
      event('43', 'server.offline', 2, 730), // another server
      event('44', 'server.offline', 1, 440), // another game
    ]);
    values.set('webhook:cursor', '40');
    post.mockResolvedValue(204);

    await service.tick();
    await service.tick();

    expect(post).toHaveBeenCalledTimes(1);
    const [url, secret, id, body] = post.mock.calls[0];
    expect([url, secret, id]).toEqual([
      'https://example.com/hook',
      'whsec_test',
      '7-41',
    ]);
    expect(JSON.parse(body)).toEqual({
      id: '41',
      type: 'server.offline',
      createdAt: '2026-12-16T00:00:00.000Z',
      appid: 730,
      serverId: 1,
      data: { rank: 3 },
    });
    expect(values.get('webhook:cursor')).toBe('44');
    expect(queue.size).toBe(0);
  });

  it('retries after 1, 5, 30 and 120 minutes, then drops the delivery', async () => {
    const { service, values, queue } = setup({}, [
      event('41', 'server.offline', 1, 730),
    ]);
    values.set('webhook:cursor', '40');
    // every attempt ends 5 seconds after its tick
    post.mockImplementation(() => {
      now += 5_000;
      return post.mock.calls.length === 1
        ? Promise.reject(new Error('timeout'))
        : Promise.resolve(500);
    });

    const sentAtMinute: number[] = [];
    for (let minute = 0; minute <= 200; minute++) {
      now = START + minute * MINUTE;
      const before = post.mock.calls.length;
      await service.tick();
      if (post.mock.calls.length > before) sentAtMinute.push(minute);
    }
    expect(sentAtMinute).toEqual([0, 1, 6, 36, 156]);
    expect(queue.size).toBe(0);
    expect(new Set(post.mock.calls.map((call) => call[2]))).toEqual(
      new Set(['7-41']),
    );
  });

  it('stops retrying once a retry succeeds', async () => {
    const { service, values, queue } = setup({}, [
      event('41', 'server.offline', 1, 730),
    ]);
    values.set('webhook:cursor', '40');
    post.mockResolvedValueOnce(503).mockResolvedValue(200);

    await service.tick();
    expect(queue.size).toBe(1);
    now += MINUTE;
    await service.tick();
    expect(post).toHaveBeenCalledTimes(2);
    expect(queue.size).toBe(0);
  });

  it('drops queued jobs of a deleted webhook or a revoked key', async () => {
    const { service, values, queue, repository } = setup({}, [
      event('41', 'server.offline', 1, 730),
    ]);
    values.set('webhook:cursor', '40');
    repository.findOneBy.mockResolvedValue(null);
    await service.tick();
    expect(post).not.toHaveBeenCalled();
    expect(queue.size).toBe(0);
  });

  it('keeps sending queued jobs while the events table cannot be read', async () => {
    const { service, values, queue, repository } = setup({}, []);
    repository.query.mockRejectedValue(new Error('no table'));
    values.set('webhook:cursor', '40');
    queue.set(
      JSON.stringify({ id: '7-41', webhookId: 7, attempt: 2, body: '{}' }),
      START,
    );
    post.mockResolvedValue(200);
    await service.tick();
    expect(post).toHaveBeenCalledTimes(1);
  });
});
