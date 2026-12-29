import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  Injectable,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Request, Response } from 'express';
import { readLoginCookie } from './login-cookie';
import { siteOrigin } from './mail.service';
import { LoginCancelled, LoginTaken } from './social-login.service';
import { PROVIDERS, type Provider } from './user-login.entity';

// The visitor comes back from another site: any failure must lead to a page, not to JSON.
// The address of the request is not logged: it holds the code of the login.
@Catch()
@Injectable()
export class SocialLoginFilter implements ExceptionFilter {
  private readonly logger = new Logger('SocialLogin');

  constructor(private readonly config: ConfigService) {}

  catch(error: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<Request>();
    const provider = request.params.provider as Provider; // not checked yet
    const reason =
      error instanceof LoginCancelled
        ? 'cancelled'
        : error instanceof LoginTaken
          ? 'taken'
          : 'failed';
    if (reason === 'failed' && !(error instanceof HttpException)) {
      this.logger.warn(
        `Login with ${provider} failed: ${(error as Error).message}`,
      );
    }

    const isConnecting = readLoginCookie(request, provider)?.connectTo;
    const path = isConnecting ? '/account' : '/login';
    const page = new URL(path, siteOrigin(this.config));
    page.searchParams.set('error', reason);
    if (Object.values(PROVIDERS).includes(provider)) {
      page.searchParams.set('provider', provider);
    }
    http.getResponse<Response>().redirect(page.href);
  }
}
