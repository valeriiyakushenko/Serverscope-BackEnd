import { Controller, Get, Inject, Res, UseGuards } from '@nestjs/common';
import {
  ApiOkResponse,
  ApiOperation,
  ApiProperty,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import Redis from 'ioredis';
import { setTimeout } from 'timers/promises';
import { DataSource } from 'typeorm';
import {
  RateLimitGuard,
  REDIS_CLIENT,
} from '../developers/guards/rate-limit.guard';

const CHECK_TIMEOUT_MS = 2000;

export class HealthDto {
  @ApiProperty({ enum: ['ok', 'degraded', 'error'] })
  status: 'ok' | 'degraded' | 'error';

  @ApiProperty({ enum: ['up', 'down'] })
  database: 'up' | 'down';

  @ApiProperty({ enum: ['up', 'down'] })
  redis: 'up' | 'down';
}

// A dead host may never answer, so silence counts as down
async function check(probe: Promise<unknown>): Promise<'up' | 'down'> {
  return Promise.race([
    probe.then(
      () => 'up' as const,
      () => 'down' as const,
    ),
    setTimeout(CHECK_TIMEOUT_MS, 'down' as const, { ref: false }),
  ]);
}

@ApiTags('health')
@UseGuards(RateLimitGuard)
@Controller('health')
export class HealthController {
  constructor(
    private readonly dataSource: DataSource,
    @Inject(REDIS_CLIENT)
    private readonly redis: Redis,
  ) {}

  @Get()
  @ApiOperation({
    summary: 'State of the database and Redis',
    description:
      'Without Redis the API still works, only without cache and rate limits: the status is `degraded`.',
  })
  @ApiOkResponse({ type: HealthDto })
  @ApiServiceUnavailableResponse({
    type: HealthDto,
    description: 'The database is down',
  })
  async getHealth(
    @Res({ passthrough: true }) response: Response,
  ): Promise<HealthDto> {
    const [database, redis] = await Promise.all([
      check(this.dataSource.query('SELECT 1')),
      check(this.redis.ping()),
    ]);
    if (database === 'down') {
      response.status(503);
      return { status: 'error', database, redis };
    }
    return { status: redis === 'up' ? 'ok' : 'degraded', database, redis };
  }
}
