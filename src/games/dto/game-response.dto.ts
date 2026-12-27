import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { NotCountedTotalsDto } from '../../farms/farms.dto';

export class GameDto {
  @ApiProperty({ description: 'Internal primary key' })
  id: number;

  @ApiProperty({ description: 'Steam App ID' })
  appid: number;

  @ApiProperty({ description: 'Game name' })
  name: string;

  @ApiPropertyOptional({ description: 'Game image URL', nullable: true })
  image_link: string | null;

  @ApiProperty({ description: 'Current total player count across all servers' })
  players: number;

  @ApiProperty({ description: 'Total number of servers' })
  servers: number;

  @ApiProperty({
    description: 'Hourly online counts for the last 24 hours',
    type: [Number],
  })
  hourly_online: number[];

  @ApiPropertyOptional({
    description: 'Last updated timestamp',
    nullable: true,
  })
  updated_at: Date | null;
}

export class GameDetailDto extends GameDto {
  @ApiProperty({
    type: NotCountedTotalsDto,
    nullable: true,
    description:
      'Servers with unusual player numbers. They are already left out of servers and players. null = not checked in this game, or not left out yet',
  })
  notCounted: NotCountedTotalsDto | null;
}

export class GamesListResponseDto {
  @ApiProperty({ type: [GameDto] })
  data: GameDto[];

  @ApiProperty({ description: 'Total number of matching games' })
  total: number;

  @ApiProperty({ description: 'Current page number' })
  page: number;

  @ApiProperty({ description: 'Items per page' })
  limit: number;
}

export class GameChartPointDto {
  @ApiProperty({ description: 'Start of the hour, UTC' }) time: string;
  @ApiProperty({
    type: Number,
    nullable: true,
    description:
      'Average players of the hour; null = nothing was collected, the last hour is not processed yet, or (Counter-Strike 2 and Counter-Strike: Source) the hour is before 2026-11-18 08:00 UTC',
  })
  players: number | null;
  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'Average number of servers with players',
  })
  servers: number | null;
}

export class GameChartResponseDto {
  @ApiProperty({ type: [GameChartPointDto] }) points: GameChartPointDto[];
}

class PlaceOnlineDto {
  @ApiProperty({ description: 'Average players over the period' })
  players: number;
  @ApiProperty({ description: 'Average number of servers with players' })
  servers: number;
  @ApiProperty({ description: 'Most players at one moment' })
  peakPlayers: number;
}

export class GameMapDto extends PlaceOnlineDto {
  @ApiProperty({ description: 'Map name; empty if the game does not send it' })
  map: string;
}

export class GameRegionDto extends PlaceOnlineDto {
  @ApiProperty({
    description:
      'Steam region code: 0 US East, 1 US West, 2 South America, 3 Europe, 4 Asia, 5 Australia, ' +
      '6 Middle East, 7 Africa, 255 world, -1 not set',
  })
  region: number;
}

export class GameMapsResponseDto {
  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'First hour with data: later than the period asks for while the history is short (it starts on 2026-12-16, for Counter-Strike 2 and Counter-Strike: Source later). null = no data',
  })
  from: string | null;
  @ApiProperty({ type: [GameMapDto] }) data: GameMapDto[];
}

export class FastGrowingServerDto {
  @ApiProperty({ description: 'Place in the list, 1 = the fastest growth' })
  place: number;
  @ApiProperty({ description: 'Server id, as in /servers/:id' }) id: number;
  @ApiProperty() name: string;
  @ApiProperty() ip: string;
  @ApiProperty() gamePort: number;
  @ApiProperty({
    description:
      'Average players now: the median of the last 3 full days. Not the players at this moment',
  })
  averagePlayers: number;
  @ApiProperty({
    description:
      'Average players before: the best 3-day median between 6 weeks and 1 week ago. 0 = a new server',
  })
  previousAveragePlayers: number;
}

export class FastGrowingResponseDto {
  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'UTC day of the calculation (once a day, the same for all games). null before the first one',
  })
  calculatedAt: string | null;
  @ApiProperty({
    type: [FastGrowingServerDto],
    description: 'Empty if no server of the game grows fast that day',
  })
  data: FastGrowingServerDto[];
}

export class FastGrowingGameDto {
  @ApiProperty({ description: 'Steam App ID' }) appid: number;
  @ApiProperty({ description: 'Game name' }) name: string;
  @ApiProperty({ type: [FastGrowingServerDto] }) data: FastGrowingServerDto[];
}

export class FastGrowingGamesResponseDto {
  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'UTC day of the calculation (once a day, the same for all games). null before the first one',
  })
  calculatedAt: string | null;
  @ApiProperty({
    type: [FastGrowingGameDto],
    description:
      'Only games with fast growing servers that day, the most played first',
  })
  games: FastGrowingGameDto[];
}

export class GameRegionsResponseDto {
  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'First hour with data: the history starts on 2026-12-16. null = no data',
  })
  from: string | null;
  @ApiProperty({ type: [GameRegionDto] }) data: GameRegionDto[];
}
