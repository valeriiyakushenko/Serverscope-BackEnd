import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DevelopersModule } from '../developers/developers.module';
import { WebhookDispatcherService } from './webhook-dispatcher.service';
import { Webhook } from './webhook.entity';
import { WebhooksController } from './webhooks.controller';
import { WebhooksService } from './webhooks.service';

@Module({
  imports: [TypeOrmModule.forFeature([Webhook]), DevelopersModule],
  controllers: [WebhooksController],
  providers: [WebhooksService, WebhookDispatcherService],
})
export class WebhooksModule {}
