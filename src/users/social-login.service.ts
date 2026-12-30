import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomBytes } from 'crypto';
import { siteOrigin } from './mail.service';
import type { Provider } from './user-login.entity';

const TIMEOUT_MS = 10_000;
const STEAM_LOGIN = 'https://steamcommunity.com/openid/login';
const OPENID_NS = 'http://specs.openid.net/auth/2.0';
const OPENID_ANY = 'http://specs.openid.net/auth/2.0/identifier_select';
const STEAM_ID = /^https:\/\/steamcommunity\.com\/openid\/id\/(\d{17})$/;
// Steam vouches only for the fields it lists as signed
const STEAM_SIGNED = [
  'op_endpoint',
  'claimed_id',
  'identity',
  'return_to',
  'response_nonce',
];
const DISCORD_ISSUER = 'https://discord.com';
const GOOGLE_ISSUERS = ['https://accounts.google.com', 'accounts.google.com'];

type OAuthProvider = Exclude<Provider, 'steam'>;
interface OAuthSettings {
  authorize: string;
  token: string;
  scope: string;
  keys: [id: string, secret: string]; // names of the environment variables
}
const OAUTH: Record<OAuthProvider, OAuthSettings> = {
  google: {
    authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
    token: 'https://oauth2.googleapis.com/token',
    scope: 'openid email',
    keys: ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'],
  },
  discord: {
    authorize: 'https://discord.com/oauth2/authorize',
    token: 'https://discord.com/api/oauth2/token',
    scope: 'identify email',
    keys: ['DISCORD_CLIENT_ID', 'DISCORD_CLIENT_SECRET'],
  },
};

// Kept in the visitor's cookie between the start and the callback
export interface LoginSecrets {
  state: string;
  verifier: string;
  nonce: string;
}

export interface Identity {
  provider: Provider;
  providerId: string;
  label: string;
  email: string | null; // only an email that the service has confirmed
}

export type CallbackQuery = Record<string, unknown>;

export class LoginCancelled extends Error {}
// This login already opens another account
export class LoginTaken extends Error {}

const random = () => randomBytes(32).toString('base64url');
const isText = (value: unknown): value is string =>
  typeof value === 'string' && value !== '';

@Injectable()
export class SocialLoginService {
  constructor(private readonly config: ConfigService) {}

  start(provider: Provider): { url: string; secrets: LoginSecrets } {
    const secrets = { state: random(), verifier: random(), nonce: random() };
    const url =
      provider === 'steam'
        ? this.steamUrl(secrets)
        : this.oauthUrl(provider, secrets);
    return { url, secrets };
  }

  // Throws LoginCancelled when the visitor has refused, and any other error when the answer cannot be trusted.
  // The messages are logged: no codes and no personal data in them.
  async finish(
    provider: Provider,
    query: CallbackQuery,
    secrets: LoginSecrets | null,
  ): Promise<Identity> {
    if (!secrets || query.state !== secrets.state) {
      throw new Error('the state is unknown or expired');
    }
    if (query.error === 'access_denied' || query['openid.mode'] === 'cancel') {
      throw new LoginCancelled();
    }
    if (provider === 'steam') return this.steamIdentity(query, secrets);
    if (provider === 'discord' && query.iss !== DISCORD_ISSUER) {
      throw new Error('wrong issuer');
    }
    if (!isText(query.code)) throw new Error('no code in the answer');
    const tokens = await this.exchange(provider, query.code, secrets);
    return provider === 'google'
      ? this.googleIdentity(tokens.id_token, secrets)
      : this.discordIdentity(tokens.access_token);
  }

  private callbackUrl(provider: Provider): string {
    return `${siteOrigin(this.config)}/api/auth/${provider}/callback`;
  }

  private clientKeys(provider: OAuthProvider): { id: string; secret: string } {
    const [id, secret] = OAUTH[provider].keys.map((name) =>
      this.config.get<string>(name),
    );
    if (!id || !secret) {
      throw new ServiceUnavailableException('This login is not available yet');
    }
    return { id, secret };
  }

  private oauthUrl(provider: OAuthProvider, secrets: LoginSecrets): string {
    const url = new URL(OAUTH[provider].authorize);
    url.search = new URLSearchParams({
      client_id: this.clientKeys(provider).id,
      redirect_uri: this.callbackUrl(provider),
      response_type: 'code',
      scope: OAUTH[provider].scope,
      state: secrets.state,
      code_challenge: createHash('sha256')
        .update(secrets.verifier)
        .digest('base64url'),
      code_challenge_method: 'S256',
      ...(provider === 'google' && { nonce: secrets.nonce }),
    }).toString();
    return url.href;
  }

  private async exchange(
    provider: OAuthProvider,
    code: string,
    secrets: LoginSecrets,
  ): Promise<Record<string, unknown>> {
    const { id, secret } = this.clientKeys(provider);
    const response = await this.request(OAUTH[provider].token, {
      method: 'POST',
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: this.callbackUrl(provider),
        client_id: id,
        client_secret: secret,
        code_verifier: secrets.verifier,
      }),
    });
    return (await response.json()) as Record<string, unknown>;
  }

  // The token comes straight from Google over HTTPS, so its signature needs no check
  private googleIdentity(idToken: unknown, secrets: LoginSecrets): Identity {
    if (!isText(idToken)) throw new Error('no ID token in the answer');
    const claims = JSON.parse(
      Buffer.from(idToken.split('.')[1] ?? '', 'base64url').toString(),
    ) as Record<string, unknown>;
    const { iss, aud, exp, nonce, sub, email, email_verified } = claims;
    if (
      !GOOGLE_ISSUERS.includes(iss as string) ||
      aud !== this.clientKeys('google').id ||
      !(Number(exp) * 1000 > Date.now()) ||
      nonce !== secrets.nonce ||
      !isText(sub)
    ) {
      throw new Error('the ID token is not for this login');
    }
    return {
      provider: 'google',
      providerId: sub,
      label: isText(email) ? email : sub,
      email: isText(email) && email_verified === true ? email : null,
    };
  }

  private async discordIdentity(accessToken: unknown): Promise<Identity> {
    if (!isText(accessToken)) throw new Error('no access token in the answer');
    const response = await this.request(
      'https://discord.com/api/v10/users/@me',
      {
        headers: { Authorization: `Bearer ${accessToken}` },
      },
    );
    const user = (await response.json()) as Record<string, unknown>;
    const { id, username, email, verified } = user;
    if (!isText(id)) throw new Error('no user in the answer');
    return {
      provider: 'discord',
      providerId: id,
      label: isText(username) ? username : id,
      email: isText(email) && verified === true ? email : null,
    };
  }

  // Steam has no state of its own, so it travels inside return_to
  private steamReturnTo({ state }: LoginSecrets): string {
    return `${this.callbackUrl('steam')}?state=${state}`;
  }

  private steamUrl(secrets: LoginSecrets): string {
    const url = new URL(STEAM_LOGIN);
    url.search = new URLSearchParams({
      'openid.ns': OPENID_NS,
      'openid.mode': 'checkid_setup',
      'openid.return_to': this.steamReturnTo(secrets),
      'openid.realm': siteOrigin(this.config),
      'openid.identity': OPENID_ANY,
      'openid.claimed_id': OPENID_ANY,
    }).toString();
    return url.href;
  }

  private async steamIdentity(
    query: CallbackQuery,
    secrets: LoginSecrets,
  ): Promise<Identity> {
    const fields = Object.entries(query).filter(([name]) =>
      name.startsWith('openid.'),
    );
    // a repeated parameter is an array: we and Steam could read different values of it
    if (!fields.every((field): field is [string, string] => isText(field[1]))) {
      throw new Error('malformed answer');
    }
    const answer = new Map(fields);
    const signed = answer.get('openid.signed')?.split(',') ?? [];
    const claimedId = answer.get('openid.claimed_id') ?? '';
    const steamId = STEAM_ID.exec(claimedId)?.[1];
    if (
      answer.get('openid.ns') !== OPENID_NS ||
      answer.get('openid.mode') !== 'id_res' ||
      answer.get('openid.op_endpoint') !== STEAM_LOGIN ||
      answer.get('openid.return_to') !== this.steamReturnTo(secrets) ||
      answer.get('openid.identity') !== claimedId ||
      !STEAM_SIGNED.every((name) => signed.includes(name)) ||
      !steamId
    ) {
      throw new Error('the answer is not for this login');
    }

    // The address is fixed: the one in the answer could belong to anyone
    const response = await this.request(STEAM_LOGIN, {
      method: 'POST',
      body: new URLSearchParams([
        ...answer.set('openid.mode', 'check_authentication'),
      ]),
    });
    const lines = (await response.text()).split('\n');
    if (!lines.includes('is_valid:true')) {
      throw new Error('Steam did not confirm the answer');
    }
    return {
      provider: 'steam',
      providerId: steamId,
      label: steamId,
      email: null,
    };
  }

  private async request(url: string, init: RequestInit): Promise<Response> {
    const response = await fetch(url, {
      ...init,
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) {
      throw new Error(`${new URL(url).host} answered ${response.status}`);
    }
    return response;
  }
}
