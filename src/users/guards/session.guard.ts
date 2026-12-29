import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { readSessionCookie, setSessionCookie } from '../session-cookie';
import type { User } from '../user.entity';
import { UsersService } from '../users.service';

// The visitor who is logged in, or null. Sends the cookie again when the session is prolonged.
export async function findVisitor(
  usersService: UsersService,
  request: Request,
  response: Response,
): Promise<User | null> {
  const code = readSessionCookie(request);
  const session = code ? await usersService.findSession(code) : null;
  if (!code || !session) return null;
  if (session.extended) setSessionCookie(response, code);
  return session.user;
}

@Injectable()
export class SessionGuard implements CanActivate {
  constructor(private readonly usersService: UsersService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const http = context.switchToHttp();
    const request = http.getRequest<Request>();
    const user = await findVisitor(
      this.usersService,
      request,
      http.getResponse<Response>(),
    );
    if (!user) throw new UnauthorizedException('Not logged in');
    request['user'] = user;
    return true;
  }
}
