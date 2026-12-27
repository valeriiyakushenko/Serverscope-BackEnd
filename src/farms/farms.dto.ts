import { ApiProperty } from '@nestjs/swagger';

export class NotCountedTotalsDto {
  @ApiProperty({ description: 'Servers left out in the last collection' })
  servers: number;
  @ApiProperty({ description: 'Players that these servers report' })
  players: number;
  @ApiProperty({
    description:
      'true = the last Steam list was incomplete, so there are at least this many',
  })
  atLeast: boolean;
}

export class NotCountedDto {
  @ApiProperty({ description: 'Why the address of the server is left out' })
  reason: string;
  @ApiProperty({ description: 'Left out since this moment' }) since: string;
  @ApiProperty({
    description:
      'When the reason was last true; for a reason about a whole day, the start of that UTC day',
  })
  lastSeenAt: string;
  @ApiProperty({
    description: 'Counted again from this moment if it does not repeat',
  })
  until: string;
}
