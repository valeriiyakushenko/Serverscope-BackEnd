import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { LetterPurpose } from './user-token.entity';

const TIMEOUT_MS = 10_000;
const REPLY_TO = 'contact@serverscope.org'; // the sender's address takes no mail
const LOCAL_SITE = 'http://localhost:5173'; // the website's dev server

const LETTERS: Record<
  LetterPurpose,
  { page: string; subject: string; text: (link: string) => string }
> = {
  confirm: {
    page: '/confirm-email',
    subject: 'Confirm your email for Serverscope',
    text: (link) =>
      `Welcome to Serverscope!\n\nOpen this link to confirm your email:\n${link}\n\n` +
      'The link works once, for 24 hours. If you did not sign up, ignore this letter.\n',
  },
  // also sent when someone signs up with an address that is already taken
  reset: {
    page: '/reset-password',
    subject: 'Set a new password for Serverscope',
    text: (link) =>
      `There is a Serverscope account with this email.\n\nOpen this link to set a new password:\n${link}\n\n` +
      'The link works once, for 1 hour. If you did not ask for it, ignore this letter: nothing will change.\n',
  },
};

export function siteOrigin(config: ConfigService): string {
  return new URL(config.get<string>('SITE_URL') || LOCAL_SITE).origin;
}

@Injectable()
export class MailService {
  private readonly logger = new Logger('Mail');

  constructor(private readonly config: ConfigService) {}

  // Without the settings the rest of the API works, only letters are off.
  // A local run needs none of them: it prints the letter instead.
  assertReady(): void {
    if (process.env.NODE_ENV !== 'production') return;
    const missing = ['RESEND_API_KEY', 'MAIL_FROM', 'SITE_URL'].some(
      (name) => !this.config.get<string>(name),
    );
    if (missing) {
      throw new ServiceUnavailableException('Accounts are not available yet');
    }
  }

  // Never rejects: the visitor's answer must not depend on it.
  // Errors are logged without the link and the address.
  async send(to: string, purpose: LetterPurpose, code: string): Promise<void> {
    try {
      const { page, subject, text } = LETTERS[purpose];
      const body = text(`${siteOrigin(this.config)}${page}#${code}`);
      const key = this.config.get<string>('RESEND_API_KEY');
      if (!key) {
        if (process.env.NODE_ENV !== 'production') {
          this.logger.log(`To: ${to}\nSubject: ${subject}\n\n${body}`);
        }
        return;
      }
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${key}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: this.config.get<string>('MAIL_FROM'),
          to,
          reply_to: REPLY_TO,
          subject,
          text: body,
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!response.ok) {
        this.logger.error(
          `Letter not sent: Resend answered ${response.status}`,
        );
      }
    } catch (error) {
      this.logger.error(`Letter not sent: ${(error as Error).message}`);
    }
  }
}
