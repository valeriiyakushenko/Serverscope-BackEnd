import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
  Unique,
} from 'typeorm';
import { User } from './user.entity';

export const PROVIDERS = {
  steam: 'steam',
  google: 'google',
  discord: 'discord',
} as const;
export type Provider = keyof typeof PROVIDERS;

// An account of another service that opens this account; at most one of each service
@Entity('user_logins')
@Unique(['user_id', 'provider'])
export class UserLogin {
  @PrimaryColumn({ type: 'varchar' })
  provider: Provider;

  // never changes there, unlike the name and the email
  @PrimaryColumn()
  provider_id: string;

  @Column()
  user_id: number;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user: User;

  // What the owner recognizes it by: SteamID, Google email or Discord name
  @Column()
  label: string;

  @CreateDateColumn({ type: 'timestamptz' })
  created_at: Date;
}
