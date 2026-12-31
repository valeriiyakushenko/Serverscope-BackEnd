import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { GamesModule } from './games/games.module';
import { Game } from './games/games.entity';
import { ServersModule } from './servers/servers.module';
import { Server } from './servers/servers.entity';
import { ServerRanking } from './servers/server-ranking.entity';
import { DevelopersModule } from './developers/developers.module';
import { ApiKey } from './developers/api-key.entity';
import { Developer } from './developers/developer.entity';
import { WebhooksModule } from './webhooks/webhooks.module';
import { Webhook } from './webhooks/webhook.entity';
import { UsersModule } from './users/users.module';
import { UserLogin } from './users/user-login.entity';
import { UserSession } from './users/user-session.entity';
import { UserToken } from './users/user-token.entity';
import { UserFavorite } from './users/user-favorite.entity';
import { User } from './users/user.entity';
import { PagesModule } from './pages/pages.module';
import { HealthController } from './health/health.controller';
import { CreateDeveloperTables1794567555884 } from './migrations/1794567555884-CreateDeveloperTables';
import { CreateWebhooks1797379200000 } from './migrations/1797379200000-CreateWebhooks';
import { RequireKeyDeveloper1797420783000 } from './migrations/1797420783000-RequireKeyDeveloper';
import { UniqueKeyHash1797935563000 } from './migrations/1797935563000-UniqueKeyHash';
import { CreateUsers1798416034000 } from './migrations/1798416034000-CreateUsers';
import { CreateUserFavorites1798417476000 } from './migrations/1798417476000-CreateUserFavorites';
import { CreateUserLogins1798582612660 } from './migrations/1798582612660-CreateUserLogins';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
    }),
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        type: 'postgres',
        host: config.get<string>('DB_HOST', 'localhost'),
        port: config.get<number>('DB_PORT', 5432),
        username: config.get<string>('DB_USERNAME'),
        password: config.get<string>('DB_PASSWORD'),
        database: config.get<string>('DB_NAME'),
        entities: [
          Game,
          Server,
          ServerRanking,
          Developer,
          ApiKey,
          Webhook,
          User,
          UserSession,
          UserToken,
          UserFavorite,
          UserLogin,
        ],
        synchronize: false,
        // the production image has no ts-node, so it applies pending migrations on start;
        // a local run (no NODE_ENV=production) never migrates the shared live database
        migrations: [
          CreateDeveloperTables1794567555884,
          CreateWebhooks1797379200000,
          RequireKeyDeveloper1797420783000,
          UniqueKeyHash1797935563000,
          CreateUsers1798416034000,
          CreateUserFavorites1798417476000,
          CreateUserLogins1798582612660,
        ],
        migrationsRun: process.env.NODE_ENV === 'production',
      }),
    }),
    GamesModule,
    ServersModule,
    DevelopersModule,
    WebhooksModule,
    UsersModule,
    PagesModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
