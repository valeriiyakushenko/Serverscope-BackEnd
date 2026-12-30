import type { CookieOptions, Request, Response } from 'express';
import { SESSION_MS } from './users.service';

const NAME = 'session';

export const cookieOptions = (): CookieOptions => ({
  httpOnly: true,
  sameSite: 'lax',
  secure: process.env.NODE_ENV === 'production',
});

export function readSessionCookie(request: Request): string | undefined {
  return /(?:^|;\s*)session=([\w-]+)/.exec(request.headers.cookie ?? '')?.[1];
}

export function setSessionCookie(response: Response, code: string): void {
  response.cookie(NAME, code, { ...cookieOptions(), maxAge: SESSION_MS });
}

export function clearSessionCookie(response: Response): void {
  response.clearCookie(NAME, cookieOptions());
}
