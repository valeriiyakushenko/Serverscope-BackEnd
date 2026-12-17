import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  Max,
  Min,
} from 'class-validator';
import { IsFilterText } from '../../common/is-filter-text';
import { INT4_MAX, MAX_PAGE } from '../../common/parse-id.pipe';

export class QueryServersDto {
  @ApiProperty({ description: 'Game appid filter' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(INT4_MAX)
  @IsNotEmpty()
  appid: number;

  @ApiPropertyOptional({ default: 1, minimum: 1, maximum: MAX_PAGE })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_PAGE)
  page?: number = 1;

  @ApiPropertyOptional({ default: 25, minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 25;

  @ApiPropertyOptional({
    description: 'Search by server name (case-insensitive)',
  })
  @IsOptional()
  @IsFilterText()
  search?: string;

  @ApiPropertyOptional({ description: 'Filter by IP address (exact match)' })
  @IsOptional()
  @IsFilterText()
  ip?: string;

  @ApiPropertyOptional({ enum: ['name', 'rank', 'players'], default: 'rank' })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => value ?? 'rank')
  @IsIn(['name', 'rank', 'players'])
  sortBy?: 'name' | 'rank' | 'players' = 'rank';

  @ApiPropertyOptional({ enum: ['asc', 'desc'], default: 'asc' })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => value ?? 'asc')
  @IsIn(['asc', 'desc'])
  sortOrder?: 'asc' | 'desc' = 'asc';

  @ApiPropertyOptional({ description: 'Exact map filter' })
  @IsOptional()
  @IsFilterText()
  map?: string;

  @ApiPropertyOptional({ description: 'Filter by VAC-secured servers' })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => {
    if (value === 'true' || value === true) return true;
    if (value === 'false' || value === false) return false;
    return value; // anything else reaches @IsBoolean and gets a 400
  })
  @IsBoolean()
  isSecure?: boolean;

  @ApiPropertyOptional({ description: 'Filter by online status' })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => {
    if (value === 'true' || value === true) return true;
    if (value === 'false' || value === false) return false;
    return value; // anything else reaches @IsBoolean and gets a 400
  })
  @IsBoolean()
  isOnline?: boolean;
}

export class QueryServersMapsDto {
  @ApiProperty({ description: 'Game appid filter' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(INT4_MAX)
  @IsNotEmpty()
  appid: number;

  @ApiPropertyOptional({
    description: 'Minimum number of servers per map',
    default: 100,
    minimum: 1,
    maximum: INT4_MAX,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(INT4_MAX)
  minServers?: number = 100;
}

export class ServerChartQueryDto {
  @ApiProperty({
    enum: ['24h', '3d', '7d', '30d'],
    description: 'Chart period',
  })
  @IsNotEmpty()
  @IsIn(['24h', '3d', '7d', '30d'])
  period: '24h' | '3d' | '7d' | '30d';
}

export class ServerHistoryQueryDto {
  @ApiProperty({
    enum: ['24h', '3d', '7d', '30d'],
    description: 'History period',
  })
  @IsNotEmpty()
  @IsIn(['24h', '3d', '7d', '30d'])
  period: '24h' | '3d' | '7d' | '30d';
}

export class ServerRankHistoryQueryDto {
  @ApiProperty({ enum: ['3d', '7d', '30d'], description: 'Rank chart period' })
  @IsNotEmpty()
  @IsIn(['3d', '7d', '30d'])
  period!: '3d' | '7d' | '30d';
}
