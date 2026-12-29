import type { Request, Response } from 'express';
import { cookieOptions } from './session-cookie';
import type { LoginSecrets } from './social-login.service';
import type { Provider } from './user-login.entity';

const NAME = 'login';
const LIFE_MS = 10 * 60_000;

export interface LoginCookie extends LoginSecrets {
  connectTo: number | null; // the user who connects this login to the account; null: a usual login
}

// Ties the callback to the browser that has pressed the button, and to the same service
export function setLoginCookie(
  response: Response,
  provider: Provider,
  { state, verifier, nonce, connectTo }: LoginCookie,
): void {
  const value = [provider, state, verifier, nonce, connectTo ?? ''].join('.');
  response.cookie(NAME, value, { ...cookieOptions(), maxAge: LIFE_MS });
}

export function readLoginCookie(
  request: Request,
  provider: Provider,
): LoginCookie | null {
  const found =
    /(?:^|;\s*)login=(\w+)\.([\w-]+)\.([\w-]+)\.([\w-]+)\.(\d*)(?:;|$)/.exec(
      request.headers.cookie ?? '',
    );
  if (found?.[1] !== provider) return null;
  const [, , state, verifier, nonce, userId] = found;
  return { state, verifier, nonce, connectTo: userId ? Number(userId) : null };
}

export function clearLoginCookie(response: Response): void {
  response.clearCookie(NAME, cookieOptions());
}
