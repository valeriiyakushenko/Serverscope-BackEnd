import { ApiProperty } from '@nestjs/swagger';
import { NotCountedDto } from '../../farms/farms.dto';

export class ServerMapDto {
  @ApiProperty() map: string;
  @ApiProperty() serverCount: number;
}

export class FilterValueDto {
  @ApiProperty({ description: 'What to send in the list filter' })
  value: string;
  @ApiProperty({ description: 'Online servers with this value' })
  servers: number;
}

export class FilterOptionValueDto extends FilterValueDto {
  @ApiProperty() label: string;
}

export class FilterOptionDto {
  @ApiProperty({ example: 'wipe' }) key: string;
  @ApiProperty({ example: 'Wipe schedule' }) label: string;
  @ApiProperty({ type: [FilterOptionValueDto] }) values: FilterOptionValueDto[];
}

export class ServerFiltersDto {
  @ApiProperty({
    type: [FilterValueDto],
    description: 'NA, SA, EU, AS, OC, AF by the country of the IP address',
  })
  regions: FilterValueDto[];
  @ApiProperty({
    type: [FilterValueDto],
    description:
      'Maps with 2 servers and more. Empty if maps do not divide the servers of the game',
  })
  maps: FilterValueDto[];
  @ApiProperty({
    type: [FilterOptionDto],
    description: 'Options of this game. Empty if it has none',
  })
  options: FilterOptionDto[];
}

export class ActivityCellDto {
  @ApiProperty({ minimum: 1, maximum: 7, description: '1 = Monday, UTC' })
  day: number;
  @ApiProperty({ minimum: 0, maximum: 23, description: 'UTC' }) hour: number;
  @ApiProperty({ description: 'Average players' }) players: number;
}

export class ServerActivityDto {
  @ApiProperty({
    type: [ActivityCellDto],
    description: 'Last 28 days. An hour of the week without data has no cell',
  })
  cells: ActivityCellDto[];
  @ApiProperty({
    type: Number,
    nullable: true,
    description:
      'Hours per day, on average over the last 7 days, with 90% and more of the player limit. null = the limit changed in the last 48 hours (many Rust servers move it with the online)',
  })
  fullHoursPerDay: number | null;
}

export class ServerRecordDto {
  @ApiProperty() players: number;
  @ApiProperty({ example: '2026-12-21', description: 'UTC day' }) day: string;
}

export class ServerPassportDto {
  @ApiProperty({ description: 'Servers of the game that have a rank' })
  rankedServers: number;
  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'Average players of the last 7 days. null = no data',
  })
  average7d: number | null;
  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'The same for the 7 days before them',
  })
  averagePrevious7d: number | null;
  @ApiProperty({ type: ServerRecordDto, nullable: true })
  record: ServerRecordDto | null;
  @ApiProperty({ description: 'When the server was first seen' })
  trackedSince: string;
}

export class ServerDetailItemDto {
  @ApiProperty({ example: 'wipe' }) key: string;
  @ApiProperty({ example: 'Wipe schedule' }) label: string;
  @ApiProperty({ example: 'Weekly' }) value: string;
  @ApiProperty({
    type: String,
    nullable: true,
    description: 'ISO date if the value is a moment, otherwise null',
  })
  time: string | null;
}

export class ServerInsightsDto {
  @ApiProperty({
    type: ServerActivityDto,
    nullable: true,
    description: 'null = less than 7 days of data',
  })
  activity: ServerActivityDto | null;
  @ApiProperty({ type: ServerPassportDto }) passport: ServerPassportDto;
  @ApiProperty({ type: [ServerDetailItemDto] }) details: ServerDetailItemDto[];
}

export class ServerItemDto {
  @ApiProperty() id: number;
  @ApiProperty() ip: string;
  @ApiProperty() queryPort: number;
  @ApiProperty() gamePort: number;
  @ApiProperty() name: string;
  @ApiProperty() appid: number;
  @ApiProperty() map: string;
  @ApiProperty() isSecure: boolean;
  @ApiProperty() isDedicated: boolean;
  @ApiProperty() os: string;
  @ApiProperty() region: number;
  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'ISO 3166-1 alpha-2 country of the IP address (IP Geolocation by DB-IP, https://db-ip.com). null = unknown',
  })
  country: string | null;
  @ApiProperty() maxPlayers: number;
  @ApiProperty() players: number;
  @ApiProperty({
    description:
      'Place in the rating of the game. 0 = no place: too new, not seen for 2 days, a copy of another server, or unusual player numbers at its address',
  })
  rank: number;
  @ApiProperty({ type: [Number] }) hourlyOnline: number[];
  @ApiProperty() isOnline: boolean;
  @ApiProperty() version: string;
  @ApiProperty() lastSeenAt: Date;
  @ApiProperty() updatedAt: Date;
  @ApiProperty() popularity: number;
  @ApiProperty() stability: number;
}

export class ServersListResponseDto {
  @ApiProperty({ type: [ServerItemDto] }) data: ServerItemDto[];
  @ApiProperty() total: number;
  @ApiProperty() page: number;
  @ApiProperty() limit: number;
  @ApiProperty() totalPages: number;
}

export class ServerDetailDto extends ServerItemDto {
  @ApiProperty() createdAt: Date;
}

export class SiteServerItemDto extends ServerItemDto {
  @ApiProperty({
    description:
      'true = left out of the totals, charts and rating of the game for unusual player numbers at its address. ' +
      'Such servers are listed only with search or ip, after all others',
  })
  notCounted: boolean;
}

export class SiteServersListResponseDto extends ServersListResponseDto {
  @ApiProperty({ type: [SiteServerItemDto] }) declare data: SiteServerItemDto[];
}

export class SiteServerDetailDto extends ServerDetailDto {
  @ApiProperty({
    type: NotCountedDto,
    nullable: true,
    description: 'null = the server is counted',
  })
  notCounted: NotCountedDto | null;
}

export class ServerChartPointDto {
  @ApiProperty() time: string;
  @ApiProperty({
    type: Number,
    nullable: true,
    description:
      'null = no data: nothing was collected (3d/7d/30d: or the last hour is not processed yet). 0 = no players',
  })
  players: number | null;
}

export class ServerChartResponseDto {
  @ApiProperty({ type: [ServerChartPointDto] }) points: ServerChartPointDto[];
}

export class ServerRankChartPointDto {
  @ApiProperty() time: string;
  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'null for a day without a ranking calculation',
  })
  rank: number | null;
  @ApiProperty({ type: Number, nullable: true }) score: number | null;
  @ApiProperty({ type: Number, nullable: true })
  uptimeRatio: number | null;
}

export class ServerRankChartResponseDto {
  @ApiProperty({ type: [ServerRankChartPointDto] })
  points: ServerRankChartPointDto[];
}

export class ServerUptimeChartPointDto {
  @ApiProperty({
    description:
      'Start of the hour (24h) or of the UTC day (3d/7d/30d) that the share is for. The last day is yesterday',
  })
  time: string;
  @ApiProperty({
    type: Number,
    nullable: true,
    description:
      'null = no data: an hour without collection (24h), a day without a ranking calculation (3d/7d/30d)',
  })
  uptimeRatio: number | null;
  @ApiProperty({ type: Number, nullable: true })
  downtimeRatio: number | null;
}

export class ServerUptimeChartResponseDto {
  @ApiProperty({ type: [ServerUptimeChartPointDto] })
  points: ServerUptimeChartPointDto[];
}
