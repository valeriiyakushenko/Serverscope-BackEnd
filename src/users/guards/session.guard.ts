import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { readSessionCookie, setSessionCookie } from '../session-cookie';
import { UsersService } from '../users.service';

@Injectable()
export class SessionGuard implements CanActivate {
  constructor(private readonly usersService: UsersService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const http = context.switchToHttp();
    const request = http.getRequest<Request>();
    const code = readSessionCookie(request);
    const session = code && (await this.usersService.findSession(code));
    if (!session) throw new UnauthorizedException('Not logged in');

    if (session.extended) setSessionCookie(http.getResponse<Response>(), code);
    request['user'] = session.user;
    return true;
  }
}
