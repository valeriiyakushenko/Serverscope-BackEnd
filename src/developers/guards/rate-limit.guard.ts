import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { Request, Response } from 'express';
import Redis from 'ioredis';
import { ApiKey } from '../api-key.entity';
import { ipBucket } from '../ip-bucket';

export const REDIS_CLIENT = 'REDIS_CLIENT';

interface TariffConfig {
  capacity: number;
  refillPerSec: number;
}

// Every tariff stays above IP_LIMITS.site, so a key is never worse than no key
const TARIFF_LIMITS: Record<string, TariffConfig> = {
  free: { capacity: 600, refillPerSec: 20 },
  pro: { capacity: 1500, refillPerSec: 50 },
  enterprise: { capacity: 3000, refillPerSec: 100 },
};

// Requests without a key are limited per IP.
// site: a whole room behind one Wi-Fi address shares the bucket. A server page is 7 requests, so 300 is
// 42 of them at once. 30 people with a click every 10 seconds each need about 9 requests per second.
// auth: 5 login or register attempts per minute against password guessing.
// letter: account routes that send an email. The mail service has a daily limit for the whole site.
// badKey: requests with an unknown or revoked API key. As wide as site, so that one broken client does not
// lock out the valid keys behind the same address.
const IP_LIMITS = {
  site: { capacity: 300, refillPerSec: 10 },
  auth: { capacity: 5, refillPerSec: 5 / 60 },
  letter: { capacity: 10, refillPerSec: 1 / 3600 },
  badKey: { capacity: 300, refillPerSec: 10 },
} satisfies Record<string, TariffConfig>;

type IpTier = keyof typeof IP_LIMITS;

export const RateLimitTier = Reflector.createDecorator<IpTier>();

const TOKEN_BUCKET_LUA = `
local key = KEYS[1]
local capacity = tonumber(ARGV[1])
local refill_rate = tonumber(ARGV[2])
local now = tonumber(ARGV[3])
local cost = tonumber(ARGV[4])

local data = redis.call('HMGET', key, 'tokens', 'last_refill')
local tokens = tonumber(data[1])
local last_refill = tonumber(data[2])

if tokens == nil or last_refill == nil then
  tokens = capacity
  last_refill = now
else
  local elapsed = math.max(0, now - last_refill)
  tokens = math.min(capacity, tokens + elapsed * refill_rate)
  last_refill = now
end

local allowed = 0
local retry_after = 0

if tokens >= 1 then
  allowed = 1
  tokens = tokens - cost
else
  allowed = 0
  retry_after = math.ceil((1 - tokens) / refill_rate)
end

local ttl = math.ceil(capacity / refill_rate) + 10
redis.call('HMSET', key, 'tokens', tokens, 'last_refill', last_refill)
redis.call('EXPIRE', key, ttl)

local reset_after = math.ceil((capacity - tokens) / refill_rate)
return { allowed, math.floor(tokens), retry_after, reset_after }
`;

// Not a provider: each guard makes its own, all the state is in Redis
export class RateLimiter {
  // Addresses without the per-IP limit, e.g. a load-test machine in the LAN
  private readonly exemptIps: Set<string>;

  constructor(
    private readonly redis: Redis,
    config: ConfigService,
  ) {
    this.exemptIps = new Set(
      (config.get<string>('RATE_LIMIT_EXEMPT_IPS') ?? '')
        .split(',')
        .map((ip) => ip.trim())
        .filter(Boolean),
    );
  }

  // Per developer, not per key: rotating keys must not multiply the limit
  async spendForKey(apiKey: ApiKey, response: Response): Promise<void> {
    const config = TARIFF_LIMITS[apiKey.tariff] ?? TARIFF_LIMITS.free;
    const redisKey = `rate_limit:developer:${apiKey.developer.id}`;
    await this.spend(redisKey, config, 1, response);
  }

  // Cost 0 only checks that the bucket is not empty
  async spendForIp(
    request: Request,
    response: Response,
    tier: IpTier,
    cost: 0 | 1 = 1,
  ): Promise<void> {
    const ip = request.ip ?? '';
    const bucket = ipBucket(ip);
    if (this.exemptIps.has(ip) || this.exemptIps.has(bucket)) return;
    const redisKey = `rate_limit:ip:${tier}:${bucket}`;
    await this.spend(redisKey, IP_LIMITS[tier], cost, response);
  }

  // Sets the X-RateLimit-* headers and throws 429 when the bucket is empty
  private async spend(
    redisKey: string,
    config: TariffConfig,
    cost: 0 | 1,
    response: Response,
  ): Promise<void> {
    let result: [number, number, number, number];
    try {
      result = (await this.redis.eval(
        TOKEN_BUCKET_LUA,
        1,
        redisKey,
        config.capacity,
        config.refillPerSec,
        Date.now() / 1000,
        cost,
      )) as [number, number, number, number];
    } catch {
      // Without Redis the limit cannot be counted: serve the request unlimited
      return;
    }
    const [allowed, remaining, retryAfter, resetAfter] = result;

    response.setHeader('X-RateLimit-Limit', config.capacity);
    response.setHeader('X-RateLimit-Remaining', remaining);
    response.setHeader('X-RateLimit-Reset', resetAfter);

    if (allowed === 0) {
      response.setHeader('Retry-After', retryAfter);
      throw new HttpException(
        `Rate limit exceeded. Try again in ${retryAfter} seconds.`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }
}

@Injectable()
export class RateLimitGuard implements CanActivate {
  private readonly limiter: RateLimiter;

  constructor(
    @Inject(REDIS_CLIENT) redis: Redis,
    private readonly reflector: Reflector,
    config: ConfigService,
  ) {
    this.limiter = new RateLimiter(redis, config);
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const http = context.switchToHttp();
    const request = http.getRequest<Request>();
    const response = http.getResponse<Response>();

    // ApiKeyGuard runs earlier and puts the key here
    const apiKey = request['apiKey'] as ApiKey | undefined;
    if (apiKey) {
      await this.limiter.spendForKey(apiKey, response);
    } else {
      const tier = this.reflector.getAllAndOverride(RateLimitTier, [
        context.getHandler(),
        context.getClass(),
      ]);
      await this.limiter.spendForIp(request, response, tier ?? 'site');
    }
    return true;
  }
}
