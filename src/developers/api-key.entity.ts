import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  CreateDateColumn,
  Index,
  JoinColumn,
} from 'typeorm';
import { Developer } from './developer.entity';

@Entity('api_keys')
export class ApiKey {
  @PrimaryGeneratedColumn()
  id: number;

  // every /v1 request finds its key by this column
  @Index({ unique: true })
  @Column()
  key_hash: string;

  @Column({ default: 'free' })
  tariff: string;

  @Column('simple-array', { nullable: true })
  permissions: string[];

  @Column({ default: false })
  is_revoked: boolean;

  @ManyToOne(() => Developer, (developer) => developer.apiKeys, {
    onDelete: 'CASCADE',
    nullable: false,
  })
  @JoinColumn({ name: 'developer_id' })
  developer: Developer;

  @CreateDateColumn()
  created_at: Date;
}
