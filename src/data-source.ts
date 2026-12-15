import { DataSource } from 'typeorm';
import * as dotenv from 'dotenv';
import { ApiKey } from './developers/api-key.entity';
import { Developer } from './developers/developer.entity';
import { Webhook } from './webhooks/webhook.entity';

dotenv.config();

export const AppDataSource = new DataSource({
  type: 'postgres',
  host: process.env.DB_HOST,
  port: parseInt(process.env.DB_PORT || '5432', 10),
  username: process.env.DB_USERNAME,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  // only the tables this API owns: the collector's tables are migrated in its own repository
  entities: [Developer, ApiKey, Webhook],
  migrations: ['src/migrations/*.ts'],
  synchronize: false,
});
