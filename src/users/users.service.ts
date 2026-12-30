import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  GoneException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import * as argon2 from 'argon2';
import { createHash, randomBytes } from 'crypto';
import {
  DataSource,
  EntityManager,
  IsNull,
  LessThan,
  MoreThan,
  Not,
} from 'typeorm';
import type { DeleteUserDto, MeDto } from './dto/users.dto';
import { type LetterKind, MailService } from './mail.service';
import { type Identity, LoginTaken } from './social-login.service';
import { type Provider, UserLogin } from './user-login.entity';
import { LetterPurpose, UserToken } from './user-token.entity';
import { UserSession } from './user-session.entity';
import { User } from './user.entity';

const HOUR_MS = 60 * 60_000;
const DAY_MS = 24 * HOUR_MS;
export const SESSION_MS = 30 * DAY_MS;
const LETTER_MS: Record<LetterKind, number> = {
  confirm: DAY_MS,
  reset: HOUR_MS,
  add: DAY_MS,
  taken: 0, // has no link, its row is only for the count
};
const LETTERS_PER_HOUR = 3;
const UNCONFIRMED_MS = 7 * DAY_MS;

interface Letter {
  kind: LetterKind;
  code: string;
}

const newCode = () => randomBytes(32).toString('base64url');
const sha256 = (code: string) =>
  createHash('sha256').update(code).digest('hex');
const fromNow = (ms: number) => new Date(Date.now() + ms);
const normalize = (email: string) => email.toLowerCase().trim();

@Injectable()
export class UsersService {
  // Checked when there is no such user, so that the time of the answer does not tell it
  private readonly nobodysHash = argon2.hash(randomBytes(32));

  constructor(
    private readonly dataSource: DataSource,
    private readonly mail: MailService,
  ) {}

  async register(email: string, password: string): Promise<void> {
    const password_hash = await argon2.hash(password);
    await this.sendLetter(email, async (manager, address) => {
      await this.removeUnconfirmed(manager);
      // two sign-ups at once must not fail on the unique email
      await manager.upsert(User, { email: address }, ['email']);
      const user = await this.lockUser(manager, { email: address });
      if (!user) return null;
      // The password of a taken address never changes here, even before it is confirmed:
      // otherwise a stranger could set his own password just before the owner confirms.
      const isNew = !user.password_hash && !user.email_confirmed_at;
      if (isNew) await manager.update(User, user.id, { password_hash });
      return this.createLetter(manager, user.id, isNew ? 'confirm' : 'reset');
    });
  }

  async resend(email: string): Promise<void> {
    await this.sendLetter(email, async (manager, address) => {
      const user = await this.lockUser(manager, { email: address });
      if (!user || user.email_confirmed_at) return null;
      return this.createLetter(manager, user.id, 'confirm');
    });
  }

  async forgot(email: string): Promise<void> {
    await this.sendLetter(email, async (manager, address) => {
      const user = await this.lockUser(manager, { email: address });
      return user && this.createLetter(manager, user.id, 'reset');
    });
  }

  async confirm(code: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const token = await this.useCode(manager, code, 'confirm');
      await (token.email
        ? this.setEmail(manager, token.user_id, token.email)
        : this.confirmEmail(manager, token.user_id));
    });
  }

  async reset(code: string, password: string): Promise<void> {
    const password_hash = await argon2.hash(password);
    await this.dataSource.transaction(async (manager) => {
      const { user_id: userId } = await this.useCode(manager, code, 'reset');
      await this.confirmEmail(manager, userId); // the letter has reached its owner
      await this.setPassword(manager, userId, password_hash);
    });
  }

  // Returns the code of the new session
  async login(
    email: string,
    password: string,
  ): Promise<{ user: User; code: string }> {
    const manager = this.dataSource.manager;
    const user = await manager.findOneBy(User, { email: normalize(email) });
    const isValid = await argon2.verify(
      user?.password_hash ?? (await this.nobodysHash),
      password,
    );
    if (!user || !isValid) {
      throw new UnauthorizedException('Wrong email or password');
    }
    if (!user.email_confirmed_at) {
      throw new ForbiddenException('Email is not confirmed');
    }

    return { user, code: await this.createSession(manager, user.id) };
  }

  // Returns the code of the new session. The first login finds the account by its email or creates one.
  loginWith(identity: Identity): Promise<string> {
    const { provider, providerId: provider_id, label } = identity;
    return this.dataSource.transaction(async (manager) => {
      const login = await manager.findOneBy(UserLogin, {
        provider,
        provider_id,
      });
      if (login && login.label !== label) {
        await manager.update(UserLogin, { provider, provider_id }, { label });
      }
      const userId = login?.user_id ?? (await this.addLogin(manager, identity));
      return this.createSession(manager, userId);
    });
  }

  // Adds the login to the account of the visitor
  async connect(
    user_id: number,
    { provider, providerId: provider_id, label }: Identity,
  ): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      await this.lockUser(manager, { id: user_id });
      const login = await manager.findOneBy(UserLogin, {
        provider,
        provider_id,
      });
      if (login && login.user_id !== user_id) throw new LoginTaken();
      // one login of each service: if there is one, the owner has just chosen another
      await manager.delete(UserLogin, { user_id, provider });
      await manager.insert(UserLogin, {
        provider,
        provider_id,
        user_id,
        label,
      });
    });
  }

  async disconnect({ id: user_id }: User, provider: Provider): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      // locked, so that two requests at once cannot remove the last two logins
      const user = await this.lockUser(manager, { id: user_id });
      const logins = await manager.findBy(UserLogin, { user_id });
      if (!logins.some((login) => login.provider === provider)) return;
      if (!user?.email && logins.length === 1) {
        throw new ConflictException('This is the only way to log in');
      }
      await manager.delete(UserLogin, { user_id, provider });
    });
  }

  // The address gets into the account only from the letter. Whether it is taken is told only to its owner.
  async addEmail({ id }: User, email: string): Promise<void> {
    await this.sendLetter(email, async (manager, address) => {
      const user = await this.lockUser(manager, { id });
      if (user?.email) {
        throw new ConflictException('The account already has an email');
      }
      const owner = await this.lockUser(manager, { email: address });
      const kind = owner?.email_confirmed_at ? 'taken' : 'add';
      return this.createLetter(manager, id, kind, address);
    });
  }

  async describe(user: User): Promise<MeDto> {
    const logins = await this.dataSource.manager.find(UserLogin, {
      where: { user_id: user.id },
      order: { created_at: 'ASC' },
    });
    return {
      id: user.id,
      email: user.email,
      hasPassword: user.password_hash !== null,
      logins: logins.map(({ provider, label }) => ({ provider, label })),
    };
  }

  async logout(code: string): Promise<void> {
    await this.dataSource.manager.delete(UserSession, {
      token_hash: sha256(code),
    });
  }

  // extended: the session was prolonged, so its cookie must be sent again
  async findSession(
    code: string,
  ): Promise<{ user: User; extended: boolean } | null> {
    const manager = this.dataSource.manager;
    const session = await manager.findOne(UserSession, {
      where: { token_hash: sha256(code), expires_at: MoreThan(new Date()) },
      relations: { user: true },
    });
    if (!session) return null;
    // once a day is enough: not every request has to write
    const extended = session.expires_at < fromNow(SESSION_MS - DAY_MS);
    if (extended) {
      await manager.update(
        UserSession,
        { token_hash: session.token_hash },
        { expires_at: fromNow(SESSION_MS) },
      );
    }
    return { user: session.user, extended };
  }

  async changePassword(
    user: User,
    sessionCode: string,
    currentPassword: string,
    password: string,
  ): Promise<void> {
    await this.checkPassword(user, currentPassword);
    const password_hash = await argon2.hash(password);
    await this.dataSource.transaction((manager) =>
      this.setPassword(manager, user.id, password_hash, sha256(sessionCode)),
    );
  }

  // Sessions and letters are deleted with the user by their foreign keys
  async remove(
    user: User,
    { password, confirm }: DeleteUserDto,
  ): Promise<void> {
    if (user.password_hash) {
      if (!password) throw new BadRequestException('Password is required');
      await this.checkPassword(user, password);
    } else if (confirm !== 'DELETE') {
      throw new BadRequestException('Type DELETE to confirm');
    }
    await this.dataSource.manager.delete(User, user.id);
  }

  private async createSession(
    manager: EntityManager,
    userId: number,
  ): Promise<string> {
    await manager.delete(UserSession, {
      user_id: userId,
      expires_at: LessThan(new Date()),
    });
    const code = newCode();
    await manager.insert(UserSession, {
      token_hash: sha256(code),
      user_id: userId,
      expires_at: fromNow(SESSION_MS),
    });
    return code;
  }

  private async addLogin(
    manager: EntityManager,
    { provider, providerId: provider_id, label, email }: Identity,
  ): Promise<number> {
    const user_id = email
      ? await this.ownerOf(manager, normalize(email))
      : await this.createWithoutEmail(manager);
    // The account may already have another login of this service. The email is enough to let in,
    // and that login stays: only its owner may replace it.
    if (!(await manager.existsBy(UserLogin, { user_id, provider }))) {
      await manager.insert(UserLogin, {
        provider,
        provider_id,
        user_id,
        label,
      });
    }
    return user_id;
  }

  // The account of an email that the visitor has proved to own
  private async ownerOf(
    manager: EntityManager,
    email: string,
  ): Promise<number> {
    await manager.upsert(User, { email }, ['email']);
    const user = (await this.lockUser(manager, { email }))!;
    if (!user.email_confirmed_at) {
      // A stranger could have signed up with this email: his password and links must not work
      const now = new Date();
      await manager.update(User, user.id, {
        email_confirmed_at: now,
        password_hash: null,
      });
      await manager.update(
        UserToken,
        { user_id: user.id, expires_at: MoreThan(now) },
        { expires_at: now },
      );
    }
    return user.id;
  }

  private async createWithoutEmail(manager: EntityManager): Promise<number> {
    const { identifiers } = await manager.insert(User, { email: null });
    return identifiers[0].id as number;
  }

  // 403, not 401: the visitor is still logged in
  private async checkPassword(user: User, password: string): Promise<void> {
    if (
      !user.password_hash ||
      !(await argon2.verify(user.password_hash, password))
    ) {
      throw new ForbiddenException('Wrong password');
    }
  }

  // The answer is the same with and without a letter, and does not wait for the mail service:
  // its time would tell whether the address has an account
  private async sendLetter(
    email: string,
    create: (manager: EntityManager, address: string) => Promise<Letter | null>,
  ): Promise<void> {
    this.mail.assertReady();
    const address = normalize(email);
    const letter = await this.dataSource.transaction((manager) =>
      create(manager, address),
    );
    if (letter) void this.mail.send(address, letter.kind, letter.code);
  }

  // Only accounts with an email that was never confirmed: one without an email has nothing to confirm
  private async removeUnconfirmed(manager: EntityManager): Promise<void> {
    await manager.delete(User, {
      email: Not(IsNull()),
      email_confirmed_at: IsNull(),
      created_at: LessThan(fromNow(-UNCONFIRMED_MS)),
    });
  }

  // Locked, so that parallel requests cannot pass the limit of letters
  private lockUser(
    manager: EntityManager,
    where: { id: number } | { email: string },
  ) {
    return manager.findOne(User, {
      where,
      lock: { mode: 'pessimistic_write' },
    });
  }

  private async createLetter(
    manager: EntityManager,
    userId: number,
    kind: LetterKind,
    newEmail: string | null = null,
  ): Promise<Letter | null> {
    // Letters to a new address are counted by the address, whoever asks for them.
    // They do not count for its account: a stranger must not use up the letters of its owner.
    const recent = await manager.countBy(UserToken, {
      ...(newEmail
        ? { email: newEmail }
        : { user_id: userId, email: IsNull() }),
      created_at: MoreThan(fromNow(-HOUR_MS)),
    });
    if (recent >= LETTERS_PER_HOUR) return null;

    // older than the longest link and not needed for the count
    await manager.delete(UserToken, {
      user_id: userId,
      created_at: LessThan(fromNow(-DAY_MS)),
    });
    const code = newCode();
    await manager.insert(UserToken, {
      token_hash: sha256(code),
      user_id: userId,
      purpose: kind === 'reset' ? 'reset' : 'confirm',
      email: newEmail,
      expires_at: fromNow(LETTER_MS[kind]),
    });
    return { kind, code };
  }

  // One UPDATE checks and spends the code, so it cannot be used twice at the same time
  private async useCode(
    manager: EntityManager,
    code: string,
    purpose: LetterPurpose,
  ): Promise<UserToken> {
    const token_hash = sha256(code);
    const now = new Date();
    const { affected } = await manager.update(
      UserToken,
      { token_hash, purpose, expires_at: MoreThan(now) },
      { expires_at: now },
    );
    if (!affected) throw new GoneException('This link has expired');
    return manager.findOneByOrFail(UserToken, { token_hash });
  }

  private async confirmEmail(manager: EntityManager, userId: number) {
    await manager.update(
      User,
      { id: userId, email_confirmed_at: IsNull() },
      { email_confirmed_at: new Date() },
    );
  }

  // The visitor has proved to own the address. An unconfirmed account with it was never opened by anyone
  // and may be a stranger's, so it gives way.
  private async setEmail(
    manager: EntityManager,
    userId: number,
    email: string,
  ): Promise<void> {
    const user = await this.lockUser(manager, { id: userId });
    if (user?.email) {
      throw new GoneException('The account already has an email');
    }
    const owner = await this.lockUser(manager, { email });
    if (owner?.email_confirmed_at) {
      throw new GoneException('This email already has an account');
    }
    if (owner) await manager.delete(User, owner.id);
    await manager.update(User, userId, {
      email,
      email_confirmed_at: new Date(),
    });
  }

  // Closes all sessions except keepSession and cancels the reset links that were not used
  private async setPassword(
    manager: EntityManager,
    userId: number,
    password_hash: string,
    keepSession = '',
  ): Promise<void> {
    await manager.update(User, userId, { password_hash });
    await manager.delete(UserSession, {
      user_id: userId,
      token_hash: Not(keepSession),
    });
    const now = new Date();
    await manager.update(
      UserToken,
      { user_id: userId, purpose: 'reset', expires_at: MoreThan(now) },
      { expires_at: now },
    );
  }
}
