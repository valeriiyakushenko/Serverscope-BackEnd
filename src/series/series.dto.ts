import { ApiProperty } from '@nestjs/swagger';
import type { FlagClass } from './series';

export class ForecastPointDto {
  @ApiProperty({ description: 'Start of the hour, UTC' }) time: string;
  @ApiProperty({ description: 'Expected average players of the hour' })
  players: number;
  @ApiProperty({
    enum: ['HW168', 'HW24', 'SN168'],
    description:
      'Model of this hour: Holt-Winters with a weekly or daily season, or the same hour a week ago',
  })
  model: string;
}

export class ForecastResponseDto {
  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'When the forecast was made (once a day, 00:00 UTC). null = no forecast for this game or server',
  })
  madeAt: string | null;
  @ApiProperty({
    type: [ForecastPointDto],
    description:
      'Hours from madeAt on, so some are already past: 168 for a game, 24 for a server. Empty without a forecast',
  })
  points: ForecastPointDto[];
}

export class FlagDto {
  @ApiProperty({
    enum: ['cap', 'flat', 'bots', 'spike_up', 'drop', 'game_anomaly'],
    description:
      'cap: more players than the limit; flat: the same online all day; bots: mostly bots; ' +
      'spike_up, drop: far from the usual online of that hour; game_anomaly: the same for the whole game',
  })
  rule: string;
  @ApiProperty({
    enum: ['hard', 'soft', 'info'],
    description: 'Weight of the rule; info only describes an event',
  })
  class: FlagClass;
  @ApiProperty({
    description:
      'Fired on at least 2 (hard) or 3 (soft) of the 7 days. Always false for info',
  })
  active: boolean;
  @ApiProperty({
    type: [String],
    description: 'UTC days the rule fired on, latest first',
  })
  days: string[];
  @ApiProperty({ description: 'Text for the latest of these days' })
  reason: string;
  @ApiProperty({
    type: 'object',
    additionalProperties: true,
    description: 'Numbers behind the reason; the fields depend on the rule',
  })
  value: Record<string, number | string>;
}

export class FlagsResponseDto {
  @ApiProperty({
    type: String,
    nullable: true,
    description: 'First of the 7 checked UTC days; null before the first check',
  })
  from: string | null;
  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Last checked UTC day (normally yesterday)',
  })
  to: string | null;
  @ApiProperty({
    type: [FlagDto],
    description: 'One item per rule that fired in these days, active first',
  })
  flags: FlagDto[];
}
