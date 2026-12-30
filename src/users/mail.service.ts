import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { letterHtml, type LetterContent } from './letter-html';

const TIMEOUT_MS = 10_000;
const REPLY_TO = 'contact@serverscope.org'; // the sender's address takes no mail
const LOCAL_SITE = 'http://localhost:5173'; // the website's dev server

// add: a new email for an account without one; taken: the same, but the email has its own account
export type LetterKind = 'confirm' | 'reset' | 'add' | 'taken';

interface Letter extends LetterContent {
  page?: string; // without it the letter has no link
  subject: string;
  text: (link: string) => string; // the note follows it
}

const TAKEN =
  'You asked to add this email to a Serverscope account, but it already belongs to another one. ' +
  'To use it here, log in to that account and delete it, then try again.';

const LETTERS: Record<LetterKind, Letter> = {
  confirm: {
    page: '/confirm-email',
    subject: 'Confirm your email for Serverscope',
    title: 'Confirm your email',
    intro: 'Welcome to Serverscope! One click, and you can log in.',
    text: (link) =>
      `Welcome to Serverscope!\n\nOpen this link to confirm your email:\n${link}`,
    button: 'Confirm email',
    note: 'The link works once, for 24 hours. If you did not sign up, ignore this letter.',
  },
  // also sent when someone signs up with an address that is already taken
  reset: {
    page: '/reset-password',
    subject: 'Set a new password for Serverscope',
    title: 'Set a new password',
    intro: 'There is a Serverscope account with this email.',
    text: (link) =>
      `There is a Serverscope account with this email.\n\nOpen this link to set a new password:\n${link}`,
    button: 'Set new password',
    note: 'The link works once, for 1 hour. If you did not ask for it, ignore this letter: nothing will change.',
  },
  add: {
    page: '/confirm-email',
    subject: 'Add this email to your Serverscope account',
    title: 'Add this email',
    intro: 'You asked to add this email to your Serverscope account.',
    text: (link) =>
      `You asked to add this email to your Serverscope account.\n\nOpen this link to finish:\n${link}`,
    button: 'Add email',
    note: 'The link works once, for 24 hours. If you did not ask for it, do not open the link: it would add your email to the account of another person.',
  },
  taken: {
    subject: 'This email already has a Serverscope account',
    title: 'This email is already used',
    intro: TAKEN,
    text: () => TAKEN,
    note: 'If you did not ask for it, ignore this letter: nothing will change.',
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
  async send(to: string, kind: LetterKind, code: string): Promise<void> {
    try {
      const letter = LETTERS[kind];
      const { page, subject } = letter;
      const link = page ? `${siteOrigin(this.config)}${page}#${code}` : '';
      const text = `${letter.text(link)}\n\n${letter.note}\n`;
      const key = this.config.get<string>('RESEND_API_KEY');
      if (!key) {
        if (process.env.NODE_ENV !== 'production') {
          this.logger.log(`To: ${to}\nSubject: ${subject}\n\n${text}`);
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
          text,
          html: letterHtml(letter, link),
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
