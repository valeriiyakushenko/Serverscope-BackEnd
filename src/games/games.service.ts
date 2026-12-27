import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Game } from './games.entity';
import {
  GameChartQueryDto,
  GameMapsQueryDto,
  GameRegionsQueryDto,
  QueryGamesDto,
} from './dto/query-games.dto';
import {
  FastGrowingGameDto,
  FastGrowingGamesResponseDto,
  FastGrowingResponseDto,
  GameChartPointDto,
  GameChartResponseDto,
  GameMapDto,
  GameMapsResponseDto,
  GameRegionDto,
  GameRegionsResponseDto,
  GamesListResponseDto,
  GameDetailDto,
} from './dto/game-response.dto';
import { escapeLike } from '../common/escape-like';
import { historyStart } from '../farms/farms';
import { FarmsService } from '../farms/farms.service';
import { FlagsResponseDto, ForecastResponseDto } from '../series/series.dto';
import { SeriesService } from '../series/series.service';

const PERIOD_HOURS = { '24h': 24, '7d': 168, '30d': 720, '90d': 2160 };

@Injectable()
export class GamesService {
  constructor(
    @InjectRepository(Game)
    private readonly gameRepository: Repository<Game>,
    private readonly seriesService: SeriesService,
    private readonly farmsService: FarmsService,
  ) {}

  async findAll(query: QueryGamesDto): Promise<GamesListResponseDto> {
    const {
      page = 1,
      limit = 20,
      sortBy = 'players',
      order = 'desc',
      search,
    } = query;

    const qb = this.gameRepository.createQueryBuilder('game');

    if (search) {
      qb.where('LOWER(game.name) LIKE :search', {
        search: `%${escapeLike(search.toLowerCase())}%`,
      });
    }

    qb.orderBy(`game.${sortBy}`, order.toUpperCase() as 'ASC' | 'DESC');
    qb.skip((page - 1) * limit).take(limit);

    const [data, total] = await qb.getManyAndCount();

    return { data, total, page, limit };
  }

  async findByAppid(appid: number): Promise<Game> {
    const game = await this.gameRepository.findOne({ where: { appid } });
    if (!game) {
      throw new NotFoundException(`Game with appid ${appid} not found`);
    }
    return game;
  }

  async findOne(appid: number): Promise<GameDetailDto> {
    const game = await this.findByAppid(appid);
    return { ...game, notCounted: await this.farmsService.findTotals(appid) };
  }

  async findForecast(appid: number): Promise<ForecastResponseDto> {
    await this.findByAppid(appid);
    return this.seriesService.findForecast('game', appid);
  }

  async findFlags(appid: number): Promise<FlagsResponseDto> {
    await this.findByAppid(appid);
    return this.seriesService.findFlags('game', appid);
  }

  async findChart(
    appid: number,
    query: GameChartQueryDto,
  ): Promise<GameChartResponseDto> {
    await this.findByAppid(appid);
    // no game_hourly row = no collection that hour (or the last hour is not rolled up yet): null
    const points = await this.gameRepository.query<GameChartPointDto[]>(
      `SELECT
         TO_CHAR(slot AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS time,
         ROUND(g.players_sum::numeric / g.samples)::int AS players,
         ROUND(g.servers_sum::numeric / g.samples)::int AS servers
       FROM generate_series(
         DATE_TRUNC('hour', NOW()) - $2 * INTERVAL '1 hour',
         DATE_TRUNC('hour', NOW()) - INTERVAL '1 hour',
         INTERVAL '1 hour'
       ) AS slot
       LEFT JOIN game_hourly g ON g.hour = slot AND g.appid = $1
         AND ($3::timestamptz IS NULL OR g.hour >= $3)
       ORDER BY slot`,
      [appid, PERIOD_HOURS[query.period], historyStart(appid)],
    );
    return { points };
  }

  async findMaps(
    appid: number,
    { period = '7d', limit = 20 }: GameMapsQueryDto,
  ): Promise<GameMapsResponseDto> {
    return this.findPlaces<GameMapDto>('map', appid, period, limit);
  }

  async findRegions(
    appid: number,
    { period = '7d' }: GameRegionsQueryDto,
  ): Promise<GameRegionsResponseDto> {
    return this.findPlaces<GameRegionDto>('region', appid, period, null);
  }

  async findFastGrowing(appid: number): Promise<FastGrowingResponseDto> {
    await this.findByAppid(appid);
    const { calculatedAt, games } = await this.findAllFastGrowing(appid);
    return { calculatedAt, data: games[0]?.data ?? [] };
  }

  // Without appid: every game that has fast growing servers, the most played first
  async findAllFastGrowing(
    appid?: number,
  ): Promise<FastGrowingGamesResponseDto> {
    // the last day of the whole table: the Worker writes all games together,
    // so a game without rows that day has an empty list, not its previous one
    const [{ day }] = await this.gameRepository.query<{ day: Date | null }[]>(
      `SELECT MAX(calculated_at) AS day FROM fast_growing_servers`,
    );
    if (!day) return { calculatedAt: null, games: [] };

    // a server that has switched to another game since the calculation is left out
    const games = await this.gameRepository.query<FastGrowingGameDto[]>(
      `SELECT
         g.appid,
         g.name,
         JSON_AGG(JSON_BUILD_OBJECT(
           'place', f.rank,
           'id', s.id,
           'name', s.name,
           'ip', s.ip,
           'gamePort', s.game_port,
           'averagePlayers', ROUND(f.level, 1),
           'previousAveragePlayers', ROUND(f.base, 1)
         ) ORDER BY f.rank) AS data
       FROM fast_growing_servers f
       JOIN servers s ON s.id = f.server_id AND s.appid = f.appid
       JOIN games g ON g.appid = f.appid
       WHERE f.calculated_at = $1 AND ($2::int IS NULL OR f.appid = $2)
       GROUP BY g.id
       ORDER BY g.players DESC, g.appid`,
      [day, appid ?? null],
    );

    // an address marked after the calculation leaves the list at once
    const farms = new Set(
      (await this.farmsService.findAddresses(appid)).map(
        (f) => `${f.appid} ${f.ip}`,
      ),
    );
    return {
      calculatedAt: day.toISOString(),
      games: games
        .map((game) => ({
          ...game,
          data: game.data.filter((s) => !farms.has(`${game.appid} ${s.ip}`)),
        }))
        .filter((game) => game.data.length > 0),
    };
  }

  // Averages over the whole hours of the period. A map or region missing from a collection had 0 players then,
  // so every sum is divided by all collections of the game: in each hour the most any region was seen in
  private async findPlaces<T>(
    place: 'map' | 'region',
    appid: number,
    period: '24h' | '7d' | '30d',
    limit: number | null,
  ): Promise<{ from: string | null; data: T[] }> {
    await this.findByAppid(appid);
    // the past maps cannot be cleaned of farms, the past regions are. GREATEST skips a null
    const start =
      place === 'map' ? await this.farmsService.findMapsStart(appid) : null;
    const window = `appid = $1
      AND hour >= GREATEST(DATE_TRUNC('hour', NOW()) - $2 * INTERVAL '1 hour', $3::timestamptz)
      AND hour < DATE_TRUNC('hour', NOW())`;
    const hours = PERIOD_HOURS[period];

    const [{ from, collections }] = await this.gameRepository.query<
      { from: Date | null; collections: number | null }[]
    >(
      `SELECT MIN(hour) AS "from", SUM(samples)::int AS collections
       FROM (
         SELECT hour, MAX(samples) AS samples FROM region_hourly
         WHERE ${window} GROUP BY hour
       ) hours`,
      [appid, hours, start],
    );
    if (!from) return { from: null, data: [] };

    const data = await this.gameRepository.query<T[]>(
      `SELECT
         ${place},
         ROUND(SUM(players_sum)::numeric / $4, 1)::float AS players,
         ROUND(SUM(servers_sum)::numeric / $4, 1)::float AS servers,
         MAX(players_max) AS "peakPlayers"
       FROM ${place}_hourly
       WHERE ${window}
       GROUP BY ${place}
       HAVING SUM(servers_sum) > 0 -- a place where only farms were seen
       ORDER BY SUM(players_sum) DESC, ${place}
       LIMIT $5`,
      [appid, hours, start, collections, limit],
    );
    return { from: from.toISOString(), data };
  }
}
