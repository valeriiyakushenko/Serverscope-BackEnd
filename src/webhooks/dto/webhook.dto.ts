import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsUrl,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { INT4_MAX } from '../../common/parse-id.pipe';
import { WEBHOOK_EVENTS } from '../webhook.entity';

export class CreateWebhookDto {
  @ApiProperty({
    example: 'https://example.com/serverscope',
    description: 'Public HTTPS address (IPv4) that receives POST requests',
  })
  @IsUrl({ protocols: ['https'], require_protocol: true, disallow_auth: true })
  @MaxLength(2048)
  url: string;

  @ApiProperty({
    enum: WEBHOOK_EVENTS,
    isArray: true,
    description:
      'server.offline / server.online: a top-100 server of its game has no players any more / has them again ' +
      '(an empty server and a stopped one are not told apart). ' +
      'ranking.top_entered: a server entered the top 10 of its game. ' +
      'anomaly.detected: the online of a server looks artificial.',
  })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayUnique()
  @IsIn(WEBHOOK_EVENTS, { each: true })
  events: string[];

  @ApiPropertyOptional({
    example: 730,
    description: 'Only events of this game. appid or serverId is required',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(INT4_MAX)
  appid?: number;

  @ApiPropertyOptional({
    example: 1,
    description: 'Only events of this server. appid or serverId is required',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(INT4_MAX)
  serverId?: number;
}

export class WebhookDto {
  @ApiProperty()
  id: number;

  @ApiProperty()
  url: string;

  @ApiProperty({ enum: WEBHOOK_EVENTS, isArray: true })
  events: string[];

  @ApiProperty({ type: Number, nullable: true })
  appid: number | null;

  @ApiProperty({ type: Number, nullable: true })
  serverId: number | null;

  @ApiProperty()
  createdAt: Date;
}

export class CreatedWebhookDto extends WebhookDto {
  @ApiProperty({ description: 'Signing secret, shown only once' })
  secret: string;
}
