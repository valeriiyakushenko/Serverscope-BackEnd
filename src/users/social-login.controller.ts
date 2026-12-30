import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Query,
  Req,
  Res,
  UnauthorizedException,
  UseFilters,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ApiBadRequestResponse,
  ApiForbiddenResponse,
  ApiFoundResponse,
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
import { LoginUrlDto, StartLoginDto } from './dto/users.dto';
import { OwnSiteGuard } from './guards/own-site.guard';
import { findVisitor } from './guards/session.guard';
import {
  clearLoginCookie,
  readLoginCookie,
  setLoginCookie,
} from './login-cookie';
import { siteOrigin } from './mail.service';
import { setSessionCookie } from './session-cookie';
import { SocialLoginFilter } from './social-login.filter';
import { SocialLoginService, type CallbackQuery } from './social-login.service';
import { ProviderParam } from './provider-param';
import { PROVIDERS, type Provider } from './user-login.entity';
import { UsersService } from './users.service';

@ApiTags('auth')
@ApiParam({ name: 'provider', enum: PROVIDERS })
@UseGuards(OwnSiteGuard, RateLimitGuard)
@Controller('auth/:provider')
export class SocialLoginController {
  constructor(
    private readonly socialLogin: SocialLoginService,
    private readonly usersService: UsersService,
    private readonly config: ConfigService,
  ) {}

  @Post('start')
  @RateLimitTier('auth')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Start the login through Steam, Google or Discord',
    description:
      'Returns the page to send the visitor to and sets a cookie for 10 minutes. ' +
      'With connect the login is added to the account of the visitor, who must be logged in.',
  })
  @ApiOkResponse({ type: LoginUrlDto })
  @ApiBadRequestResponse({ description: 'Invalid body' })
  @ApiUnauthorizedResponse({ description: 'connect without a session' })
  @ApiForbiddenResponse({ description: 'The request is not from the website' })
  @ApiNotFoundResponse({ description: 'Unknown service' })
  @ApiTooManyRequestsResponse({ description: 'Too many attempts from this IP' })
  @ApiServiceUnavailableResponse({ description: 'The service is not set up' })
  async start(
    @ProviderParam() provider: Provider,
    @Body() dto: StartLoginDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<LoginUrlDto> {
    let connectTo: number | null = null;
    if (dto.connect) {
      const user = await findVisitor(this.usersService, request, response);
      if (!user) throw new UnauthorizedException('Not logged in');
      connectTo = user.id;
    }
    const { url, secrets } = this.socialLogin.start(provider);
    setLoginCookie(response, provider, { ...secrets, connectTo });
    return { url };
  }

  @Get('callback')
  @RateLimitTier('site')
  @UseFilters(SocialLoginFilter)
  @ApiOperation({
    summary: 'The service sends the visitor back here',
    description:
      'Logs in, and creates the account at the first login. ' +
      'After a start with connect adds the login to the account instead.',
  })
  @ApiFoundResponse({
    description:
      'To /login, or to /login?error=cancelled|failed&provider=... without a session. ' +
      'After a start with connect: to /account, or to /account?error=cancelled|failed|taken&provider=...',
  })
  async callback(
    @ProviderParam() provider: Provider,
    @Query() query: CallbackQuery,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    const secrets = readLoginCookie(request, provider);
    clearLoginCookie(response);
    const identity = await this.socialLogin.finish(provider, query, secrets);
    const connectTo = secrets?.connectTo;
    if (connectTo) {
      // someone else could have logged in here since the start
      const user = await findVisitor(this.usersService, request, response);
      if (user?.id !== connectTo) throw new Error('the visitor has logged out');
      await this.usersService.connect(connectTo, identity);
    } else {
      setSessionCookie(response, await this.usersService.loginWith(identity));
    }
    const page = connectTo ? '/account' : '/login';
    response.redirect(`${siteOrigin(this.config)}${page}`);
  }
}
