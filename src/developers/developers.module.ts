import { Logger, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import Redis from 'ioredis';
import { Developer } from './developer.entity';
import { ApiKey } from './api-key.entity';
import { ApiKeyGuard } from './guards/api-key.guard';
import { RateLimitGuard, REDIS_CLIENT } from './guards/rate-limit.guard';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { AuthService } from './auth.service';
import { AuthController } from './auth.controller';
import { ApiKeysService } from './api-keys.service';
import { ApiKeysController } from './api-keys.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature([Developer, ApiKey]),
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: config.getOrThrow<string>('JWT_SECRET'),
        signOptions: {
          expiresIn: 60 * 60 * 24 * 7,
        },
      }),
    }),
  ],
  controllers: [AuthController, ApiKeysController],
  providers: [
    {
      provide: REDIS_CLIENT,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const logger = new Logger('RedisClient');
        // Fail fast instead of queueing commands while Redis is down
        const client = new Redis({
          host: config.get<string>('REDIS_HOST', '127.0.0.1'),
          port: Number(config.get<string>('REDIS_PORT', '6379')),
          password: config.get<string>('REDIS_PASSWORD') || undefined,
          enableOfflineQueue: false,
          maxRetriesPerRequest: 1,
        });

        // Log each outage once, not every reconnect attempt
        let down = false;
        client.on('error', (err) => {
          if (down) return;
          down = true;
          logger.error(`Redis connection error: ${err.message}`);
        });
        client.on('ready', () => {
          if (down) logger.log('Redis connection restored');
          down = false;
        });

        return client;
      },
    },
    AuthService,
    ApiKeysService,
    ApiKeyGuard,
    RateLimitGuard,
    JwtAuthGuard,
  ],
  exports: [
    ApiKeyGuard,
    RateLimitGuard,
    JwtAuthGuard,
    JwtModule,
    REDIS_CLIENT,
    TypeOrmModule,
  ],
})
export class DevelopersModule {}
