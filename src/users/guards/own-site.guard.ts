import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Request, Response } from 'express';
import { siteOrigin } from '../mail.service';

// Runs first on every account route. A browser sends Origin with every request that is not a GET,
// so another site cannot use the visitor's cookie.
@Injectable()
export class OwnSiteGuard implements CanActivate {
  constructor(private readonly config: ConfigService) {}

  canActivate(context: ExecutionContext): boolean {
    const http = context.switchToHttp();
    const request = http.getRequest<Request>();
    // set here and not by @Header, so that errors have it too
    http.getResponse<Response>().setHeader('Cache-Control', 'no-store');
    if (
      request.method !== 'GET' &&
      request.headers.origin !== siteOrigin(this.config)
    ) {
      throw new ForbiddenException('Only the Serverscope website may do this');
    }
    return true;
  }
}
