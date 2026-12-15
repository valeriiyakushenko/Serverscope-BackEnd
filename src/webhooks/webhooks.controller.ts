import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiSecurity,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { ParseIdPipe } from '../common/parse-id.pipe';
import { ApiKey } from '../developers/api-key.entity';
import { ApiKeyGuard } from '../developers/guards/api-key.guard';
import { RateLimitGuard } from '../developers/guards/rate-limit.guard';
import {
  CreatedWebhookDto,
  CreateWebhookDto,
  WebhookDto,
} from './dto/webhook.dto';
import { WebhooksService } from './webhooks.service';

@ApiTags('v1/webhooks')
@ApiSecurity('X-API-Key')
@ApiUnauthorizedResponse({
  description: 'Missing, invalid, or revoked API key',
})
@ApiTooManyRequestsResponse({ description: 'Rate limit exceeded' })
@UseGuards(ApiKeyGuard, RateLimitGuard)
@Controller({ path: 'webhooks', version: '1' })
export class WebhooksController {
  constructor(private readonly webhooksService: WebhooksService) {}

  @Post()
  @ApiOperation({
    summary: 'Subscribe a URL to events (the secret is shown only once)',
    description:
      'Each delivery is a POST with a JSON body `{ id, type, createdAt, appid, serverId, data }`. ' +
      '`X-Serverscope-Signature: t=<unix seconds>,v1=<hex>` is HMAC-SHA256 of `<t>.<raw body>` with the secret. ' +
      'Any answer except 2xx within 5 seconds is retried after 1, 5, 30 and 120 minutes. ' +
      'A delivery can arrive twice: skip a repeated `X-Serverscope-Delivery`.',
  })
  @ApiCreatedResponse({ type: CreatedWebhookDto })
  @ApiBadRequestResponse({ description: 'Invalid body or non-public URL' })
  @ApiConflictResponse({ description: 'Too many webhooks for this key' })
  create(
    @Req() req: Request,
    @Body() dto: CreateWebhookDto,
  ): Promise<CreatedWebhookDto> {
    return this.webhooksService.create((req['apiKey'] as ApiKey).id, dto);
  }

  @Get()
  @ApiOperation({ summary: 'List the webhooks of this API key' })
  @ApiOkResponse({ type: [WebhookDto] })
  findAll(@Req() req: Request): Promise<WebhookDto[]> {
    return this.webhooksService.findAll((req['apiKey'] as ApiKey).id);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete a webhook' })
  @ApiNoContentResponse({ description: 'Webhook deleted' })
  @ApiNotFoundResponse({ description: 'Webhook not found' })
  remove(
    @Req() req: Request,
    @Param('id', ParseIdPipe) id: number,
  ): Promise<void> {
    return this.webhooksService.remove((req['apiKey'] as ApiKey).id, id);
  }
}
