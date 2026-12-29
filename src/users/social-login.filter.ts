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
import { siteOrigin } from './mail.service';
import { LoginCancelled } from './social-login.service';
import { PROVIDERS } from './user-login.entity';

// The visitor comes back from another site: any failure must lead to a page, not to JSON.
// The address of the request is not logged: it holds the code of the login.
@Catch()
@Injectable()
export class SocialLoginFilter implements ExceptionFilter {
  private readonly logger = new Logger('SocialLogin');

  constructor(private readonly config: ConfigService) {}

  catch(error: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const { provider } = http.getRequest<Request>().params;
    const isCancelled = error instanceof LoginCancelled;
    if (!isCancelled && !(error instanceof HttpException)) {
      this.logger.warn(
        `Login with ${String(provider)} failed: ${(error as Error).message}`,
      );
    }

    const page = new URL('/login', siteOrigin(this.config));
    page.searchParams.set('error', isCancelled ? 'cancelled' : 'failed');
    if (Object.values<unknown>(PROVIDERS).includes(provider)) {
      page.searchParams.set('provider', String(provider));
    }
    http.getResponse<Response>().redirect(page.href);
  }
}
