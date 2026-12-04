import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { createHash, randomBytes } from 'crypto';
import { ApiKey } from './api-key.entity';

@Injectable()
export class ApiKeysService {
  constructor(
    @InjectRepository(ApiKey)
    private readonly apiKeyRepository: Repository<ApiKey>,
  ) {}

  async createKey(developerId: number) {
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

    if (!apiKey.is_revoked) {
      apiKey.is_revoked = true;
      await this.apiKeyRepository.save(apiKey);
    }

    return {
      id: apiKey.id,
      isRevoked: apiKey.is_revoked,
    };
  }
}
