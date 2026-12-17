import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsEnum, IsIn, IsInt, IsOptional, Max, Min } from 'class-validator';
import { IsFilterText } from '../../common/is-filter-text';
import { MAX_PAGE } from '../../common/parse-id.pipe';

export enum SortByField {
  PLAYERS = 'players',
  SERVERS = 'servers',
  NAME = 'name',
}

export enum SortOrder {
  ASC = 'asc',
  DESC = 'desc',
}

export class QueryGamesDto {
  @ApiPropertyOptional({
    description: 'Page number',
    default: 1,
    minimum: 1,
    maximum: MAX_PAGE,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_PAGE)
  page?: number = 1;

  @ApiPropertyOptional({
    description: 'Items per page',
    default: 20,
    minimum: 1,
    maximum: 100,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 20;

  @ApiPropertyOptional({
    description: 'Field to sort by',
    enum: SortByField,
    default: SortByField.PLAYERS,
  })
  @IsOptional()
  @IsEnum(SortByField)
  sortBy?: SortByField = SortByField.PLAYERS;

  @ApiPropertyOptional({
    description: 'Sort direction',
    enum: SortOrder,
    default: SortOrder.DESC,
  })
  @IsOptional()
  @IsEnum(SortOrder)
  order?: SortOrder = SortOrder.DESC;

  @ApiPropertyOptional({
    description: 'Search by game name (case-insensitive, partial match)',
  })
  @IsOptional()
  @IsFilterText()
  search?: string;
}

export class GameChartQueryDto {
  @ApiProperty({
    enum: ['24h', '7d', '30d', '90d'],
    description: 'Chart period',
  })
  @IsIn(['24h', '7d', '30d', '90d'])
  period: '24h' | '7d' | '30d' | '90d';
}

export class GameRegionsQueryDto {
  @ApiPropertyOptional({
    enum: ['24h', '7d', '30d'],
    default: '7d',
    description: 'Period to average over',
  })
  @IsOptional()
  @IsIn(['24h', '7d', '30d'])
  period?: '24h' | '7d' | '30d' = '7d';
}

export class GameMapsQueryDto extends GameRegionsQueryDto {
  @ApiPropertyOptional({
    description: 'How many maps, the most played first',
    default: 20,
    minimum: 1,
    maximum: 100,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 20;
}
