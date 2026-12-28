import { Module } from '@nestjs/common';
import { DevelopersModule } from '../developers/developers.module';
import { ServersModule } from '../servers/servers.module';
import { FavoritesController } from './favorites.controller';
import { FavoritesService } from './favorites.service';
import { MailService } from './mail.service';
import { MeController } from './me.controller';
import { UsersAuthController } from './users-auth.controller';
import { UsersService } from './users.service';

@Module({
  imports: [DevelopersModule, ServersModule], // rate limits, favorite servers
  controllers: [UsersAuthController, MeController, FavoritesController],
  providers: [UsersService, MailService, FavoritesService],
})
export class UsersModule {}
