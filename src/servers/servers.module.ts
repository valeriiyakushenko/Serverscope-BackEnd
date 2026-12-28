import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Server } from './servers.entity';
import { ServerRanking } from './server-ranking.entity';
import { ServersService } from './servers.service';
import { ServersController } from './servers.controller';
import { DeveloperServersController } from './developer-servers.controller';
import { FarmsService } from '../farms/farms.service';
import { SeriesService } from '../series/series.service';
import { DevelopersModule } from '../developers/developers.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([Server, ServerRanking]),
    DevelopersModule,
  ],
  controllers: [ServersController, DeveloperServersController],
  providers: [ServersService, SeriesService, FarmsService],
  exports: [ServersService],
})
export class ServersModule {}
