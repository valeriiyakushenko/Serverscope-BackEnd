import {
  Body,
  Controller,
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
  ApiGoneResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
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
  EmailDto,
  LetterCodeDto,
  LoginUserDto,
  MeDto,
  RegisterUserDto,
  ResetPasswordDto,
} from './dto/users.dto';
import { OwnSiteGuard } from './guards/own-site.guard';
import {
  clearSessionCookie,
  readSessionCookie,
  setSessionCookie,
} from './session-cookie';
import { UsersService } from './users.service';

const SAME_ANSWER =
  'The answer is the same whether the address has an account or not. ' +
  'An address gets at most 3 letters per hour.';

@ApiTags('auth')
@ApiBadRequestResponse({ description: 'Invalid body' })
@ApiForbiddenResponse({ description: 'The request is not from the website' })
@ApiTooManyRequestsResponse({ description: 'Too many attempts from this IP' })
@RateLimitTier('auth')
@UseGuards(OwnSiteGuard, RateLimitGuard)
@Controller('auth')
export class UsersAuthController {
  constructor(private readonly usersService: UsersService) {}

  @Post('register')
  @RateLimitTier('letter')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Sign up on the website and get a letter with a link',
    description: `${SAME_ANSWER} A taken address gets a link to set a new password.`,
  })
  @ApiNoContentResponse({ description: 'Check the mailbox' })
  @ApiServiceUnavailableResponse({ description: 'Mail is not set up' })
  register(@Body() dto: RegisterUserDto): Promise<void> {
    return this.usersService.register(dto.email, dto.password);
  }

  @Post('confirm')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Confirm the email with the code from the letter' })
  @ApiNoContentResponse({ description: 'Confirmed, now log in' })
  @ApiGoneResponse({ description: 'The link is unknown, used or expired' })
  confirm(@Body() dto: LetterCodeDto): Promise<void> {
    return this.usersService.confirm(dto.token);
  }

  @Post('resend')
  @RateLimitTier('letter')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Send the confirmation letter again',
    description: SAME_ANSWER,
  })
  @ApiNoContentResponse({ description: 'Check the mailbox' })
  @ApiServiceUnavailableResponse({ description: 'Mail is not set up' })
  resend(@Body() dto: EmailDto): Promise<void> {
    return this.usersService.resend(dto.email);
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Log in: sets the session cookie for 30 days' })
  @ApiOkResponse({ type: MeDto })
  @ApiUnauthorizedResponse({ description: 'Wrong email or password' })
  @ApiForbiddenResponse({
    description: 'Email is not confirmed, or the request is not from the site',
  })
  async login(
    @Body() dto: LoginUserDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<MeDto> {
    const { user, code } = await this.usersService.login(
      dto.email,
      dto.password,
    );
    setSessionCookie(response, code);
    return this.usersService.describe(user);
  }

  @Post('logout')
  @RateLimitTier('site')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Log out; not an error without a session' })
  @ApiNoContentResponse({ description: 'The session is closed' })
  async logout(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    const code = readSessionCookie(request);
    if (code) await this.usersService.logout(code);
    clearSessionCookie(response);
  }

  @Post('forgot')
  @RateLimitTier('letter')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Send a link to set a new password',
    description: SAME_ANSWER,
  })
  @ApiNoContentResponse({ description: 'Check the mailbox' })
  @ApiServiceUnavailableResponse({ description: 'Mail is not set up' })
  forgot(@Body() dto: EmailDto): Promise<void> {
    return this.usersService.forgot(dto.email);
  }

  @Post('reset')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Set a new password with the code from the letter',
    description: 'Closes all sessions.',
  })
  @ApiNoContentResponse({ description: 'The password is changed, now log in' })
  @ApiGoneResponse({ description: 'The link is unknown, used or expired' })
  reset(@Body() dto: ResetPasswordDto): Promise<void> {
    return this.usersService.reset(dto.token, dto.password);
  }
}
