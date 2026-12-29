import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseEnumPipe,
  Post,
  Query,
  Req,
  Res,
  UseFilters,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ApiForbiddenResponse,
  ApiFoundResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import {
  RateLimitGuard,
  RateLimitTier,
} from '../developers/guards/rate-limit.guard';
import { LoginUrlDto } from './dto/users.dto';
import { OwnSiteGuard } from './guards/own-site.guard';
import {
  clearLoginCookie,
  readLoginCookie,
  setLoginCookie,
} from './login-cookie';
import { siteOrigin } from './mail.service';
import { setSessionCookie } from './session-cookie';
import { SocialLoginFilter } from './social-login.filter';
import { SocialLoginService, type CallbackQuery } from './social-login.service';
import { PROVIDERS, type Provider } from './user-login.entity';
import { UsersService } from './users.service';

const ProviderParam = () =>
  Param(
    'provider',
    new ParseEnumPipe(PROVIDERS, { errorHttpStatusCode: HttpStatus.NOT_FOUND }),
  );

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
      'Returns the page to send the visitor to and sets a cookie for 10 minutes.',
  })
  @ApiOkResponse({ type: LoginUrlDto })
  @ApiForbiddenResponse({ description: 'The request is not from the website' })
  @ApiNotFoundResponse({ description: 'Unknown service' })
  @ApiTooManyRequestsResponse({ description: 'Too many attempts from this IP' })
  @ApiServiceUnavailableResponse({ description: 'The service is not set up' })
  start(
    @ProviderParam() provider: Provider,
    @Res({ passthrough: true }) response: Response,
  ): LoginUrlDto {
    const { url, secrets } = this.socialLogin.start(provider);
    setLoginCookie(response, provider, secrets);
    return { url };
  }

  @Get('callback')
  @RateLimitTier('site')
  @UseFilters(SocialLoginFilter)
  @ApiOperation({
    summary: 'The service sends the visitor back here',
    description: 'Logs in, and creates the account at the first login.',
  })
  @ApiFoundResponse({
    description:
      'To /login, or to /login?error=cancelled|failed&provider=... without a session',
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
    setSessionCookie(response, await this.usersService.loginWith(identity));
    response.redirect(`${siteOrigin(this.config)}/login`);
  }
}
