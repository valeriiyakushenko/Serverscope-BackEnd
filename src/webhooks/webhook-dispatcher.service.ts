import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import Redis from 'ioredis';
import { Repository } from 'typeorm';
import { REDIS_CLIENT } from '../developers/guards/rate-limit.guard';
import { postWebhook } from './webhook-delivery';
import { Webhook } from './webhook.entity';

const TICK_MS = 60_000;
// No TTL on either key: Redis evicts only keys that have one
const CURSOR_KEY = 'webhook:cursor'; // id of the last event put into the queue
const QUEUE_KEY = 'webhook:queue'; // sorted set of jobs, score = time of the next attempt
const EVENTS_PER_TICK = 1000;
const JOBS_PER_BATCH = 100;
const RETRY_DELAYS_MS = [1, 5, 30, 120].map((minutes) => minutes * 60_000);
// The delay counts from the end of the attempt, some seconds after the tick. Without this
// a retry would not be due yet at its own tick and would wait one more minute
const RETRY_EARLY_MS = 10_000;

interface EventRow {
  id: string; // bigint
  type: string;
  server_id: number;
  appid: number;
  payload: unknown;
  created_at: Date;
}

interface Job {
  id: string;
  webhookId: number;
  attempt: number;
  body: string;
}

// shortcut: one dispatcher at a time, since a job is not locked while it is sent;
// claim jobs atomically before running a second production instance
@Injectable()
export class WebhookDispatcherService implements OnModuleInit {
  private readonly logger = new Logger('Webhooks');
  private readonly lastErrors = new Map<string, string>();
  private running = false;

  constructor(
    @InjectRepository(Webhook)
    private readonly webhookRepository: Repository<Webhook>,
    @Inject(REDIS_CLIENT)
    private readonly redis: Redis,
  ) {}

  onModuleInit() {
    // a local run shares the live database and would send everything a second time
    if (process.env.NODE_ENV !== 'production') return;
    setInterval(() => void this.tick(), TICK_MS);
  }

  async tick(): Promise<void> {
    if (this.running) return;
    this.running = true;
    await this.attempt('Reading events', () => this.enqueueNewEvents());
    await this.attempt('Deliveries', () => this.deliverDue());
    this.running = false;
  }

  // Log each outage once, not every minute
  private async attempt(name: string, step: () => Promise<void>) {
    try {
      await step();
      this.lastErrors.delete(name);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (this.lastErrors.get(name) !== message) {
        this.logger.error(`${name} failed: ${message}`);
      }
      this.lastErrors.set(name, message);
    }
  }

  private async enqueueNewEvents(): Promise<void> {
    const cursor = await this.redis.get(CURSOR_KEY);
    if (cursor === null) {
      // first run: start from now, not from the stored history
      const [{ last }] = await this.webhookRepository.query<
        Array<{ last: string }>
      >(`SELECT COALESCE(MAX(id), 0) AS last FROM events`);
      await this.redis.set(CURSOR_KEY, last);
      return;
    }

    // a minute of delay: an event with a smaller id may still be in an open transaction
    const events = await this.webhookRepository.query<EventRow[]>(
      `SELECT id, type, server_id, appid, payload, created_at FROM events
       WHERE id > $1 AND created_at < now() - INTERVAL '1 minute'
       ORDER BY id LIMIT $2`,
      [cursor, EVENTS_PER_TICK],
    );
    if (events.length === 0) return;

    const webhooks = await this.webhookRepository.findBy({
      api_key: { is_revoked: false },
    });

    // one transaction: a crash neither loses the jobs nor queues them twice
    const multi = this.redis.multi();
    for (const event of events) {
      for (const webhook of webhooks) {
        if (
          !webhook.events.includes(event.type) ||
          (webhook.appid !== null && webhook.appid !== event.appid) ||
          (webhook.server_id !== null && webhook.server_id !== event.server_id)
        ) {
          continue;
        }
        const job: Job = {
          id: `${webhook.id}-${event.id}`,
          webhookId: webhook.id,
          attempt: 1,
          body: JSON.stringify({
            id: event.id,
            type: event.type,
            createdAt: event.created_at,
            appid: event.appid,
            serverId: event.server_id,
            data: event.payload,
          }),
        };
        multi.zadd(QUEUE_KEY, Date.now(), JSON.stringify(job));
      }
    }
    multi.set(CURSOR_KEY, events[events.length - 1].id);
    await multi.exec();
  }

  private async deliverDue(): Promise<void> {
    for (;;) {
      const due = await this.redis.zrangebyscore(
        QUEUE_KEY,
        '-inf',
        Date.now(),
        'LIMIT',
        0,
        JOBS_PER_BATCH,
      );
      if (due.length === 0) return;
      await Promise.all(due.map((raw) => this.deliver(raw)));
    }
  }

  // The job leaves the queue only after the attempt, so a crash repeats it instead of losing it
  private async deliver(raw: string): Promise<void> {
    const job = JSON.parse(raw) as Job;
    const webhook = await this.webhookRepository.findOneBy({
      id: job.webhookId,
      api_key: { is_revoked: false },
    });
    if (!webhook) {
      await this.redis.zrem(QUEUE_KEY, raw);
      return;
    }

    let failure: string;
    try {
      const status = await postWebhook(
        webhook.url,
        webhook.secret,
        job.id,
        job.body,
      );
      if (status >= 200 && status < 300) {
        await this.redis.zrem(QUEUE_KEY, raw);
        return;
      }
      failure = `HTTP ${status}`;
    } catch (err) {
      failure = err instanceof Error ? err.message : String(err);
    }

    const delay = RETRY_DELAYS_MS[job.attempt - 1];
    if (delay === undefined) {
      await this.redis.zrem(QUEUE_KEY, raw);
      this.logger.warn(
        `Delivery ${job.id} dropped after ${job.attempt} attempts: ${failure}`,
      );
      return;
    }
    await this.redis
      .multi()
      .zrem(QUEUE_KEY, raw)
      .zadd(
        QUEUE_KEY,
        Date.now() + delay - RETRY_EARLY_MS,
        JSON.stringify({ ...job, attempt: job.attempt + 1 }),
      )
      .exec();
  }
}
