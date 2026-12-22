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
const IP_LIMITS = {
  site: { capacity: 300, refillPerSec: 10 },
  auth: { capacity: 5, refillPerSec: 5 / 60 },
} satisfies Record<string, TariffConfig>;

export const RateLimitTier =
  Reflector.createDecorator<keyof typeof IP_LIMITS>();

const TOKEN_BUCKET_LUA = `
local key = KEYS[1]
local capacity = tonumber(ARGV[1])
local refill_rate = tonumber(ARGV[2])
local now = tonumber(ARGV[3])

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
  tokens = tokens - 1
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

@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(
    @Inject(REDIS_CLIENT)
    private readonly redis: Redis,
    private readonly reflector: Reflector,
    config: ConfigService,
  ) {
    // Addresses without the per-IP limit, e.g. a load-test machine in the LAN
    this.exemptIps = new Set(
      (config.get<string>('RATE_LIMIT_EXEMPT_IPS') ?? '')
        .split(',')
        .map((ip) => ip.trim())
        .filter(Boolean),
    );
  }

  private readonly exemptIps: Set<string>;

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const http = context.switchToHttp();
    const request = http.getRequest<Request>();
    const response = http.getResponse<Response>();

    // Дані ключа сюди вже поклав попередній ApiKeyGuard
    const apiKey = request['apiKey'] as ApiKey | undefined;
    let config: TariffConfig;
    let redisKey: string;
    if (apiKey) {
      config = TARIFF_LIMITS[apiKey.tariff] ?? TARIFF_LIMITS.free;
      // Per developer, not per key: rotating keys must not multiply the limit
      redisKey = `rate_limit:developer:${apiKey.developer.id}`;
    } else {
      const ip = request.ip ?? '';
      const bucket = ipBucket(ip);
      if (this.exemptIps.has(ip) || this.exemptIps.has(bucket)) return true;
      const tier =
        this.reflector.getAllAndOverride(RateLimitTier, [
          context.getHandler(),
          context.getClass(),
        ]) ?? 'site';
      config = IP_LIMITS[tier];
      redisKey = `rate_limit:ip:${tier}:${bucket}`;
    }
    const nowInSeconds = Date.now() / 1000;

    let result: [number, number, number, number];
    try {
      result = (await this.redis.eval(
        TOKEN_BUCKET_LUA,
        1,
        redisKey,
        config.capacity,
        config.refillPerSec,
        nowInSeconds,
      )) as [number, number, number, number];
    } catch {
      // Without Redis the limit cannot be counted: serve the request unlimited
      return true;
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

    return true;
  }
}
