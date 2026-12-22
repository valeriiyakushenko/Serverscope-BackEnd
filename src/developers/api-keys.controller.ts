import {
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
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { ParseIdPipe } from '../common/parse-id.pipe';
import { ApiKeysService } from './api-keys.service';
import { JwtAuthGuard, JwtDeveloperPayload } from './guards/jwt-auth.guard';
import { RateLimitGuard } from './guards/rate-limit.guard';

@ApiTags('v1/keys')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Missing or invalid JWT token' })
@UseGuards(RateLimitGuard, JwtAuthGuard)
@Controller({ path: 'keys', version: '1' })
export class ApiKeysController {
  constructor(private readonly apiKeysService: ApiKeysService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Generate a new API key (shown only once)' })
  @ApiCreatedResponse({ description: 'API key successfully generated' })
  @ApiConflictResponse({ description: 'Too many active API keys' })
  create(@Req() req: Request) {
    const developer = req['developer'] as JwtDeveloperPayload;
    return this.apiKeysService.createKey(developer.sub);
  }

  @Get()
  @ApiOperation({ summary: 'List all API keys of the authenticated developer' })
  @ApiOkResponse({ description: 'List of API keys metadata' })
  findAll(@Req() req: Request) {
    const developer = req['developer'] as JwtDeveloperPayload;
    return this.apiKeysService.getDeveloperKeys(developer.sub);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Revoke an API key by ID and delete its webhooks' })
  @ApiOkResponse({ description: 'API key successfully revoked' })
  @ApiNotFoundResponse({ description: 'API key not found' })
  revoke(@Req() req: Request, @Param('id', ParseIdPipe) id: number) {
    const developer = req['developer'] as JwtDeveloperPayload;
    return this.apiKeysService.revokeKey(developer.sub, id);
  }
}
