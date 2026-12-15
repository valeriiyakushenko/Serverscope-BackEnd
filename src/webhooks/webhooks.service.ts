import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { randomBytes } from 'crypto';
import { Repository } from 'typeorm';
import {
  CreatedWebhookDto,
  CreateWebhookDto,
  WebhookDto,
} from './dto/webhook.dto';
import { resolvePublicAddress } from './webhook-delivery';
import { Webhook } from './webhook.entity';

const MAX_PER_KEY = 5;

function toDto(webhook: Webhook): WebhookDto {
  return {
    id: webhook.id,
    url: webhook.url,
    events: webhook.events,
    appid: webhook.appid,
    serverId: webhook.server_id,
    createdAt: webhook.created_at,
  };
}

@Injectable()
export class WebhooksService {
  constructor(
    @InjectRepository(Webhook)
    private readonly webhookRepository: Repository<Webhook>,
  ) {}

  async create(
    apiKeyId: number,
    dto: CreateWebhookDto,
  ): Promise<CreatedWebhookDto> {
    if (dto.appid == null && dto.serverId == null) {
      throw new BadRequestException('appid or serverId is required');
    }

    const url = new URL(dto.url);
    try {
      await resolvePublicAddress(url.hostname);
    } catch {
      throw new BadRequestException(
        'url must point to a public IPv4 address that resolves in DNS',
      );
    }

    const count = await this.webhookRepository.countBy({
      api_key: { id: apiKeyId },
    });
    if (count >= MAX_PER_KEY) {
      throw new ConflictException(
        `An API key can have at most ${MAX_PER_KEY} webhooks`,
      );
    }

    const saved = await this.webhookRepository.save(
      this.webhookRepository.create({
        url: url.href,
        secret: `whsec_${randomBytes(24).toString('hex')}`,
        events: dto.events,
        appid: dto.appid ?? null,
        server_id: dto.serverId ?? null,
        api_key: { id: apiKeyId },
      }),
    );
    return { ...toDto(saved), secret: saved.secret };
  }

  async findAll(apiKeyId: number): Promise<WebhookDto[]> {
    const webhooks = await this.webhookRepository.find({
      where: { api_key: { id: apiKeyId } },
      order: { id: 'ASC' },
    });
    return webhooks.map(toDto);
  }

  async remove(apiKeyId: number, id: number): Promise<void> {
    const webhook = await this.webhookRepository.findOneBy({
      id,
      api_key: { id: apiKeyId },
    });
    if (!webhook) throw new NotFoundException('Webhook not found');
    await this.webhookRepository.remove(webhook);
  }
}
