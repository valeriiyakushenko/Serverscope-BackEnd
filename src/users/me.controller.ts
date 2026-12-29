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
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import {
  RateLimitGuard,
  RateLimitTier,
} from '../developers/guards/rate-limit.guard';
import {
  ChangePasswordDto,
  DeleteUserDto,
  EmailDto,
  MeDto,
} from './dto/users.dto';
import { OwnSiteGuard } from './guards/own-site.guard';
import { SessionGuard } from './guards/session.guard';
import { ProviderParam } from './provider-param';
import { clearSessionCookie, readSessionCookie } from './session-cookie';
import { PROVIDERS, type Provider } from './user-login.entity';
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

  @Post('email')
  @RateLimitTier('letter')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Add an email to an account without one',
    description:
      'Sends a link to the address, and the email is added when it is opened. ' +
      'The answer is the same if the address has another account: its letter has no link. ' +
      'An address gets at most 3 such letters per hour.',
  })
  @ApiNoContentResponse({ description: 'Check the mailbox' })
  @ApiBadRequestResponse({ description: 'Invalid body' })
  @ApiConflictResponse({ description: 'The account already has an email' })
  @ApiServiceUnavailableResponse({ description: 'Mail is not set up' })
  addEmail(@Req() request: Request, @Body() dto: EmailDto): Promise<void> {
    return this.usersService.addEmail(request['user'] as User, dto.email);
  }

  @Delete('logins/:provider')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Disconnect Steam, Google or Discord',
    description: 'Not an error if it is not connected.',
  })
  @ApiParam({ name: 'provider', enum: PROVIDERS })
  @ApiNoContentResponse({ description: 'The service is not connected' })
  @ApiNotFoundResponse({ description: 'Unknown service' })
  @ApiConflictResponse({
    description: 'The only way to log in to an account without an email',
  })
  disconnect(
    @Req() request: Request,
    @ProviderParam() provider: Provider,
  ): Promise<void> {
    return this.usersService.disconnect(request['user'] as User, provider);
  }

  @Delete()
  @RateLimitTier('auth')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Delete the account and all its data',
    description:
      'Needs the password, or the word DELETE in confirm if there is none.',
  })
  @ApiNoContentResponse({ description: 'The account is deleted' })
  @ApiBadRequestResponse({ description: 'Invalid body' })
  @ApiForbiddenResponse({ description: 'Wrong password' })
  async remove(
    @Req() request: Request,
    @Body() dto: DeleteUserDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.usersService.remove(request['user'] as User, dto);
    clearSessionCookie(response);
  }
}
