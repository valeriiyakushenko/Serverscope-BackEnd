import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Game } from './games.entity';
import { GamesController } from './games.controller';
import { DeveloperGamesController } from './developer-games.controller';
import { GamesService } from './games.service';
import { FarmsService } from '../farms/farms.service';
import { SeriesService } from '../series/series.service';
import { DevelopersModule } from '../developers/developers.module';

@Module({
  imports: [TypeOrmModule.forFeature([Game]), DevelopersModule],
  controllers: [GamesController, DeveloperGamesController],
  providers: [GamesService, SeriesService, FarmsService],
  exports: [GamesService],
})
export class GamesModule {}
