import { Module } from '@nestjs/common';
import { DevelopersModule } from '../developers/developers.module';
import { FarmsService } from '../farms/farms.service';
import { GamesModule } from '../games/games.module';
import { ServersModule } from '../servers/servers.module';
import { PagesController } from './pages.controller';
import { PagesService } from './pages.service';
import { SearchThresholdService } from './search-threshold.service';

@Module({
  imports: [DevelopersModule, GamesModule, ServersModule],
  controllers: [PagesController],
  providers: [PagesService, SearchThresholdService, FarmsService],
})
export class PagesModule {}
