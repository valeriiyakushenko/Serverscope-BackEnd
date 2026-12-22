import {
  CanActivate,
  ExecutionContext,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { createHash } from 'crypto';
import { Request, Response } from 'express';
import Redis from 'ioredis';
import { ApiKey } from '../api-key.entity';
import { RateLimiter, REDIS_CLIENT } from './rate-limit.guard';

@Injectable()
export class ApiKeyGuard implements CanActivate {
  private readonly limiter: RateLimiter;

  constructor(
    @InjectRepository(ApiKey)
    private readonly apiKeyRepository: Repository<ApiKey>,
    @Inject(REDIS_CLIENT) redis: Redis,
    config: ConfigService,
  ) {
    this.limiter = new RateLimiter(redis, config);
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const http = context.switchToHttp();
    const request = http.getRequest<Request>();
    const response = http.getResponse<Response>();
    const rawHeader = request.headers['x-api-key'];
    const apiKey = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;

    if (!apiKey || typeof apiKey !== 'string' || !apiKey.trim()) {
      throw new UnauthorizedException('Missing X-API-Key header');
    }

    // An address that has sent too many wrong keys gets 429 without a database query
    await this.limiter.spendForIp(request, response, 'badKey', 0);

    const keyHash = createHash('sha256').update(apiKey.trim()).digest('hex');

    const keyRecord = await this.apiKeyRepository.findOne({
      where: { key_hash: keyHash },
      relations: { developer: true },
    });

    if (!keyRecord || keyRecord.is_revoked) {
      await this.limiter.spendForIp(request, response, 'badKey');
      throw new UnauthorizedException('Invalid or revoked API key');
    }

    request['apiKey'] = keyRecord;

    return true;
  }
}
