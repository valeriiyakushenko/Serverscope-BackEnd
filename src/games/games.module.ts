import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Game } from './games.entity';
import { GamesController } from './games.controller';
import { GamesService } from './games.service';
import { DevelopersModule } from '../developers/developers.module';

@Module({
  imports: [TypeOrmModule.forFeature([Game]), DevelopersModule],
  controllers: [GamesController],
  providers: [GamesService],
})
export class GamesModule {}
