import { Module } from '@nestjs/common';
import { DevelopersModule } from '../developers/developers.module';
import { MailService } from './mail.service';
import { MeController } from './me.controller';
import { UsersAuthController } from './users-auth.controller';
import { UsersService } from './users.service';

@Module({
  imports: [DevelopersModule], // rate limits
  controllers: [UsersAuthController, MeController],
  providers: [UsersService, MailService],
})
export class UsersModule {}
