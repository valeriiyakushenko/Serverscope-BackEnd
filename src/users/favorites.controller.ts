import {
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { ParseIdPipe } from '../common/parse-id.pipe';
import { RateLimitGuard } from '../developers/guards/rate-limit.guard';
import { ServerItemDto } from '../servers/dto/server-response.dto';
import { FavoritesService, MAX_FAVORITES } from './favorites.service';
import { OwnSiteGuard } from './guards/own-site.guard';
import { SessionGuard } from './guards/session.guard';
import type { User } from './user.entity';

@ApiTags('me')
@ApiUnauthorizedResponse({ description: 'Not logged in' })
@ApiTooManyRequestsResponse({ description: 'Rate limit exceeded' })
@UseGuards(OwnSiteGuard, RateLimitGuard, SessionGuard)
@Controller('me/favorites')
export class FavoritesController {
  constructor(private readonly favoritesService: FavoritesService) {}

  @Get()
  @ApiOperation({
    summary: 'Favorite servers of the visitor, of all games',
    description:
      'All of them, also those that lists leave out. Servers online come first by their place, then the offline ones.',
  })
  @ApiOkResponse({ type: [ServerItemDto] })
  findAll(@Req() request: Request): Promise<ServerItemDto[]> {
    return this.favoritesService.findAll((request['user'] as User).id);
  }

  @Put(':serverId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Add a server; not an error if it is there' })
  @ApiNoContentResponse({ description: 'The server is a favorite' })
  @ApiBadRequestResponse({ description: 'Invalid id' })
  @ApiNotFoundResponse({ description: 'Server not found' })
  @ApiConflictResponse({ description: `Already ${MAX_FAVORITES} servers` })
  add(
    @Req() request: Request,
    @Param('serverId', ParseIdPipe) serverId: number,
  ): Promise<void> {
    return this.favoritesService.add((request['user'] as User).id, serverId);
  }

  @Delete(':serverId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Remove a server; not an error if it is not there' })
  @ApiNoContentResponse({ description: 'The server is not a favorite' })
  @ApiBadRequestResponse({ description: 'Invalid id' })
  remove(
    @Req() request: Request,
    @Param('serverId', ParseIdPipe) serverId: number,
  ): Promise<void> {
    return this.favoritesService.remove((request['user'] as User).id, serverId);
  }
}
