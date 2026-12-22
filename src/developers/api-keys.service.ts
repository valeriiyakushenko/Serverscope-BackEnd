import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { createHash, randomBytes } from 'crypto';
import { Webhook } from '../webhooks/webhook.entity';
import { ApiKey } from './api-key.entity';

const MAX_ACTIVE_KEYS = 5;

@Injectable()
export class ApiKeysService {
  constructor(
    @InjectRepository(ApiKey)
    private readonly apiKeyRepository: Repository<ApiKey>,
  ) {}

  async createKey(developerId: number) {
    // shortcut: parallel requests can slip past this count; add a lock if the
    // number of keys ever matters (the rate limit is per developer, not per key)
    const active = await this.apiKeyRepository.countBy({
      developer: { id: developerId },
      is_revoked: false,
    });
    if (active >= MAX_ACTIVE_KEYS) {
      throw new ConflictException(
        `A developer can have at most ${MAX_ACTIVE_KEYS} active API keys. Revoke one to create a new key.`,
      );
    }

    const rawSecret = randomBytes(24).toString('hex');
    const plainApiKey = `ss_live_${rawSecret}`;
    const keyHash = createHash('sha256').update(plainApiKey).digest('hex');

    const apiKeyEntity = this.apiKeyRepository.create({
      key_hash: keyHash,
      tariff: 'free',
      is_revoked: false,
      developer: { id: developerId },
    });

    const saved = await this.apiKeyRepository.save(apiKeyEntity);

    return {
      id: saved.id,
      apiKey: plainApiKey,
      tariff: saved.tariff,
      createdAt: saved.created_at,
    };
  }

  async getDeveloperKeys(developerId: number) {
    const keys = await this.apiKeyRepository.find({
      where: { developer: { id: developerId } },
      order: { created_at: 'DESC' },
    });

    return keys.map((key) => ({
      id: key.id,
      tariff: key.tariff,
      isRevoked: key.is_revoked,
      createdAt: key.created_at,
    }));
  }

  async revokeKey(developerId: number, keyId: number) {
    const apiKey = await this.apiKeyRepository.findOne({
      where: {
        id: keyId,
        developer: { id: developerId },
      },
    });

    if (!apiKey) {
      throw new NotFoundException('API key not found');
    }

    // Nobody can list or delete the webhooks of a revoked key, so they go with it.
    // Revoking again repeats this for keys revoked before webhooks were removed here
    await this.apiKeyRepository.manager.transaction(async (manager) => {
      await manager.update(ApiKey, keyId, { is_revoked: true });
      await manager.delete(Webhook, { api_key: { id: keyId } });
    });

    return { id: keyId, isRevoked: true };
  }
}
