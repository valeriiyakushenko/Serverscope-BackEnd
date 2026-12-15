import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { ApiKey } from '../developers/api-key.entity';

export const WEBHOOK_EVENTS = [
  'server.offline',
  'server.online',
  'ranking.top_entered',
  'anomaly.detected',
] as const;

@Entity('webhooks')
export class Webhook {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  url: string;

  // plain text: the signature of every delivery needs the secret itself, a hash is not enough
  @Column()
  secret: string;

  @Column('simple-array')
  events: string[];

  @Column('int', { nullable: true })
  appid: number | null;

  @Column('int', { nullable: true })
  server_id: number | null;

  @ManyToOne(() => ApiKey, { onDelete: 'CASCADE', nullable: false })
  @JoinColumn({ name: 'api_key_id' })
  api_key: ApiKey;

  @CreateDateColumn()
  created_at: Date;
}
