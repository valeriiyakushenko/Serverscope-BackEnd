import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { ServerItemDto } from '../servers/dto/server-response.dto';
import { Server } from '../servers/servers.entity';
import { ServersService } from '../servers/servers.service';
import { UserFavorite } from './user-favorite.entity';
import { User } from './user.entity';

export const MAX_FAVORITES = 100;

@Injectable()
export class FavoritesService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly serversService: ServersService,
  ) {}

  async findAll(userId: number): Promise<ServerItemDto[]> {
    const favorites = await this.dataSource.manager.findBy(UserFavorite, {
      user_id: userId,
    });
    return this.serversService.findByIds(favorites.map((f) => f.server_id));
  }

  async add(userId: number, serverId: number): Promise<void> {
    if (!(await this.dataSource.manager.existsBy(Server, { id: serverId }))) {
      throw new NotFoundException(`Server with id ${serverId} not found`);
    }
    const favorite = { user_id: userId, server_id: serverId };
    await this.dataSource.transaction(async (manager) => {
      // the lock keeps parallel requests of one user within the limit
      await manager.findOne(User, {
        where: { id: userId },
        lock: { mode: 'pessimistic_write' },
      });
      if (await manager.existsBy(UserFavorite, favorite)) return;
      const count = await manager.countBy(UserFavorite, { user_id: userId });
      if (count >= MAX_FAVORITES) {
        throw new ConflictException(
          `You can have up to ${MAX_FAVORITES} favorite servers`,
        );
      }
      await manager.insert(UserFavorite, favorite);
    });
  }

  async remove(userId: number, serverId: number): Promise<void> {
    await this.dataSource.manager.delete(UserFavorite, {
      user_id: userId,
      server_id: serverId,
    });
  }
}
