import {
  CallHandler,
  ExecutionContext,
  Inject,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Request, Response } from 'express';
import Redis from 'ioredis';
import { Observable, of, tap } from 'rxjs';
import { REDIS_CLIENT } from '../developers/guards/rate-limit.guard';

const CYCLE_SEC = 15 * 60;
// Collection starts at :00/:15/:30/:45 and ends within ~2.5 min,
// so cached answers expire 5 min into each slot
const OFFSET_SEC = 5 * 60;

export function secondsToNextRefresh(nowMs: number): number {
  const sec = Math.floor(nowMs / 1000);
  return (
    CYCLE_SEC - ((((sec - OFFSET_SEC) % CYCLE_SEC) + CYCLE_SEC) % CYCLE_SEC)
  );
}

@Injectable()
export class RedisCacheInterceptor implements NestInterceptor {
  private readonly enabled: boolean;

  constructor(
    @Inject(REDIS_CLIENT)
    private readonly redis: Redis,
    config: ConfigService,
  ) {
    this.enabled = config.get<string>('CACHE_ENABLED') !== 'false';
  }

  async intercept(
    context: ExecutionContext,
    next: CallHandler,
  ): Promise<Observable<unknown>> {
    if (!this.enabled) return next.handle();

    const http = context.switchToHttp();
    const request = http.getRequest<Request>();
    const response = http.getResponse<Response>();
    const key = `cache:${request.originalUrl}`;

    let cached: string | null = null;
    try {
      cached = await this.redis.get(key);
    } catch {
      // Without Redis the request goes to the database
    }
    if (cached !== null) {
      response.setHeader('X-Cache', 'HIT');
      return of(JSON.parse(cached));
    }

    response.setHeader('X-Cache', 'MISS');
    return next.handle().pipe(
      tap((body) => {
        this.redis
          .set(
            key,
            JSON.stringify(body),
            'EX',
            secondsToNextRefresh(Date.now()),
          )
          .catch(() => undefined);
      }),
    );
  }
}
