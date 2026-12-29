import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import {
  RateLimitGuard,
  RateLimitTier,
} from '../developers/guards/rate-limit.guard';
import { ChangePasswordDto, DeleteUserDto, MeDto } from './dto/users.dto';
import { OwnSiteGuard } from './guards/own-site.guard';
import { SessionGuard } from './guards/session.guard';
import { clearSessionCookie, readSessionCookie } from './session-cookie';
import type { User } from './user.entity';
import { UsersService } from './users.service';

@ApiTags('me')
@ApiUnauthorizedResponse({ description: 'Not logged in' })
@ApiTooManyRequestsResponse({ description: 'Rate limit exceeded' })
@UseGuards(OwnSiteGuard, RateLimitGuard, SessionGuard)
@Controller('me')
export class MeController {
  constructor(private readonly usersService: UsersService) {}

  @Get()
  @ApiOperation({ summary: 'The visitor who is logged in' })
  @ApiOkResponse({ type: MeDto })
  getMe(@Req() request: Request): Promise<MeDto> {
    return this.usersService.describe(request['user'] as User);
  }

  @Post('password')
  @RateLimitTier('auth')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Change the password and close other sessions' })
  @ApiNoContentResponse({ description: 'The password is changed' })
  @ApiBadRequestResponse({ description: 'Invalid body' })
  @ApiForbiddenResponse({ description: 'Wrong current password' })
  changePassword(
    @Req() request: Request,
    @Body() dto: ChangePasswordDto,
  ): Promise<void> {
    return this.usersService.changePassword(
      request['user'] as User,
      readSessionCookie(request)!,
      dto.currentPassword,
      dto.password,
    );
  }

  @Delete()
  @RateLimitTier('auth')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete the account and all its data' })
  @ApiNoContentResponse({ description: 'The account is deleted' })
  @ApiBadRequestResponse({ description: 'Invalid body' })
  @ApiForbiddenResponse({ description: 'Wrong password' })
  async remove(
    @Req() request: Request,
    @Body() dto: DeleteUserDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.usersService.remove(request['user'] as User, dto.password);
    clearSessionCookie(response);
  }
}
