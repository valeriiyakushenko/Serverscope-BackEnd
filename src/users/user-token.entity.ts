import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
} from 'typeorm';
import { User } from './user.entity';

export type LetterPurpose = 'confirm' | 'reset';

// One row per letter. A used code expires at once, but its row stays: letters are counted by these rows.
@Entity('user_tokens')
export class UserToken {
  @PrimaryColumn()
  token_hash: string;

  @Index()
  @Column()
  user_id: number;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user: User;

  @Column({ type: 'varchar' })
  purpose: LetterPurpose;

  @Column({ type: 'timestamptz' })
  expires_at: Date;

  @CreateDateColumn({ type: 'timestamptz' })
  created_at: Date;
}
