import { Module } from '@nestjs/common';
import { DevelopersModule } from '../developers/developers.module';
import { ServersModule } from '../servers/servers.module';
import { FavoritesController } from './favorites.controller';
import { FavoritesService } from './favorites.service';
import { MailService } from './mail.service';
import { MeController } from './me.controller';
import { SocialLoginController } from './social-login.controller';
import { SocialLoginService } from './social-login.service';
import { UsersAuthController } from './users-auth.controller';
import { UsersService } from './users.service';

@Module({
  imports: [DevelopersModule, ServersModule], // rate limits, favorite servers
  controllers: [
    UsersAuthController,
    SocialLoginController,
    MeController,
    FavoritesController,
  ],
  providers: [UsersService, SocialLoginService, MailService, FavoritesService],
})
export class UsersModule {}
