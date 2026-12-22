import { ApiProperty } from '@nestjs/swagger';
import { Server } from '../servers.entity';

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
  @ApiProperty() rank: number;
  @ApiProperty({ type: [Number] }) hourlyOnline: number[];
  @ApiProperty() isOnline: boolean;
  @ApiProperty() version: string;
  @ApiProperty() lastSeenAt: Date;
  @ApiProperty() updatedAt: Date;
  @ApiProperty() popularity: number;
  @ApiProperty() stability: number;
}

export class ServersListResponseDto {
  @ApiProperty({ type: [ServerItemDto] }) data: Partial<Server>[];
  @ApiProperty() total: number;
  @ApiProperty() page: number;
  @ApiProperty() limit: number;
  @ApiProperty() totalPages: number;
}

export class ServerDetailDto extends ServerItemDto {
  @ApiProperty() createdAt: Date;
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
