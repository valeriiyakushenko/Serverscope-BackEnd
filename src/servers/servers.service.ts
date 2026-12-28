import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { escapeLike } from '../common/escape-like';
import { FarmsService } from '../farms/farms.service';
import { countryOf } from '../geo/country';
import { regionOf } from '../geo/region';
import { SeriesService } from '../series/series.service';
import { FlagsResponseDto, ForecastResponseDto } from '../series/series.dto';
import { Server } from './servers.entity';
import { ServerRanking } from './server-ranking.entity';
import { activityOf, averageOf, HourRow } from './server-insights';
import {
  countFilters,
  FilterRow,
  hasOptions,
  parseOptions,
  readDetails,
} from './server-options';
import {
  QueryServersDto,
  QueryServersFiltersDto,
  QueryServersMapsDto,
  ServerChartQueryDto,
  ServerHistoryQueryDto,
  ServerRankHistoryQueryDto,
} from './dto/query-servers.dto';
import {
  ServerFiltersDto,
  ServerInsightsDto,
  ServerMapDto,
  ServerDetailDto,
  ServerItemDto,
  ServersListResponseDto,
  ServerChartResponseDto,
  ServerRankChartResponseDto,
  ServerUptimeChartResponseDto,
} from './dto/server-response.dto';

const SERVER_SELECT_FIELDS = [
  'server.id',
  'server.ip',
  'server.queryPort',
  'server.gamePort',
  'server.name',
  'server.appid',
  'server.map',
  'server.isSecure',
  'server.isDedicated',
  'server.os',
  'server.region',
  'server.maxPlayers',
  'server.players',
  'server.rank',
  'server.hourlyOnline',
  'server.isOnline',
  'server.version',
  'server.lastSeenAt',
  'server.updatedAt',
];

// a missing daily ranking stays null: Number(null) would turn it into a fake 0
function toNumberOrNull(value: number | string | null): number | null {
  return value === null ? null : Number(value);
}

// servers with no players for this long are left out of lists; their page and history stay reachable by id
const HIDE_AFTER = '5 days';

// rankings are daily: an older one is not the current popularity and stability of a server that has left the ranking
const RANKING_MAX_AGE = '36 hours';

const slotOf = (time: string): string =>
  `date_bin('15 minutes', ${time}, '2000-01-01 00:00+00')`;

// CTE "points": the 96 collection slots of server $1 before end, with its players (null = no point in the slot)
// and whether its game was collected. Only then is a missing point 0 players; otherwise there is no data.
// An hour with all 4 collections is known from game_hourly. Slots of a partial hour, or of one that is not rolled up
// yet, are searched one by one: some server of the game has a point there.
// shortcut: the search looks at the 300 best ranked online servers, so that an empty slot stays cheap; a slot that
// none of them was in would count as not collected (checked on 48 hours of all games: at least 9 were in every slot)
const last24hPoints = (end: string): string => `
  me AS (
    SELECT appid FROM servers WHERE id = $1
  ),
  slots AS (
    -- integer bounds: the planner knows there are 96 rows
    SELECT ${end} - n * INTERVAL '15 minutes' AS slot
    FROM generate_series(1, 96) n
  ),
  own AS (
    SELECT ${slotOf('recorded_at')} AS slot, AVG(players)::int AS players
    FROM online_raw
    WHERE server_id = $1
      AND recorded_at >= ${end} - INTERVAL '24 hours'
      AND recorded_at <  ${end}
    GROUP BY 1
  ),
  full_hours AS (
    SELECT hour
    FROM game_hourly
    WHERE appid = (SELECT appid FROM me)
      AND hour >= DATE_TRUNC('hour', ${end}) - INTERVAL '24 hours'
      AND samples = 4
  ),
  game_servers AS MATERIALIZED (
    SELECT id
    FROM servers
    WHERE appid = (SELECT appid FROM me) AND is_online AND rank > 0
    ORDER BY rank
    LIMIT 300
  ),
  points AS (
    SELECT
      slots.slot,
      own.players,
      CASE
        WHEN own.slot IS NOT NULL OR f.hour IS NOT NULL THEN true
        ELSE EXISTS (
          SELECT 1
          FROM game_servers s
          JOIN online_raw r ON r.server_id = s.id
          WHERE r.recorded_at >= slots.slot
            AND r.recorded_at <  slots.slot + INTERVAL '15 minutes'
        )
      END AS collected
    FROM slots
    LEFT JOIN own ON own.slot = slots.slot
    LEFT JOIN full_hours f ON f.hour = DATE_TRUNC('hour', slots.slot)
  )`;

@Injectable()
export class ServersService {
  constructor(
    @InjectRepository(Server)
    private readonly serverRepository: Repository<Server>,
    @InjectRepository(ServerRanking)
    private readonly rankingRepository: Repository<ServerRanking>,
    private readonly seriesService: SeriesService,
    private readonly farmsService: FarmsService,
  ) {}

  async findAll(query: QueryServersDto): Promise<ServersListResponseDto> {
    const {
      appid,
      page = 1,
      limit = 25,
      search,
      ip,
      sortBy = 'rank',
      sortOrder = 'asc',
      map,
      region,
      options,
      isSecure,
      isOnline,
    } = query;

    const qb = this.serverRepository
      .createQueryBuilder('server')
      .select(SERVER_SELECT_FIELDS)
      .where('server.appid = :appid', { appid })
      .andWhere(`server.lastSeenAt >= NOW() - INTERVAL '${HIDE_AFTER}'`);

    if (search) {
      qb.andWhere('server.name ILIKE :search', {
        search: `%${escapeLike(search)}%`,
      });
    }

    if (ip !== undefined) {
      qb.andWhere('server.ip = :ip', { ip });
    }

    // servers of farms are found only by name or IP, and stand after all others
    const farms = await this.farmIps(appid);
    if (!search && ip === undefined && farms.length > 0) {
      qb.andWhere('server.ip <> ALL(:farms)', { farms });
    }

    if (map !== undefined) {
      qb.andWhere('LOWER(server.map) = LOWER(:map)', { map });
    }

    if (isSecure !== undefined) {
      qb.andWhere('server.isSecure = :isSecure', { isSecure });
    }

    if (isOnline !== undefined) {
      qb.andWhere('server.isOnline = :isOnline', { isOnline });
    }

    // the country and the options are not columns: they are read from the servers that pass the filters above
    if (region !== undefined || options !== undefined) {
      const wanted = parseOptions(options ?? '');
      const now = Date.now();
      const candidates = await qb
        .clone()
        .select('server.id', 'id')
        .addSelect('server.ip', 'ip')
        .addSelect(options === undefined ? `''` : 'server.gametypeRaw', 'tags')
        .getRawMany<{ id: number; ip: string; tags: string }>();
      const ids = candidates
        .filter(
          (s) =>
            (region === undefined || regionOf(s.ip) === region) &&
            hasOptions(appid, s.tags, wanted, now),
        )
        .map((s) => s.id);
      qb.andWhere('server.id = ANY(:ids)', { ids });
    }

    if ((search || ip !== undefined) && farms.length > 0) {
      qb.addOrderBy('CASE WHEN server.ip = ANY(:farms) THEN 1 ELSE 0 END');
      qb.setParameter('farms', farms);
    }
    if (sortBy === 'rank') {
      qb.addOrderBy('CASE WHEN server.rank = 0 THEN 1 ELSE 0 END', 'ASC');
    }
    qb.addOrderBy(
      `server.${sortBy}`,
      sortOrder.toUpperCase() as 'ASC' | 'DESC',
    );
    // unique tie-breaker: without it OFFSET pages repeat and skip rows among equal players/rank
    qb.addOrderBy('server.id', 'ASC');

    qb.skip((page - 1) * limit).take(limit);

    const [data, total] = await qb.getManyAndCount();

    return {
      data: await this.toItems(data, (s) => farms.includes(s.ip)),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  // All of them, also those that findAll hides. Online ones first by place, then offline ones; no place is last
  async findByIds(ids: number[]): Promise<ServerItemDto[]> {
    const [servers, farms] = await Promise.all([
      this.serverRepository
        .createQueryBuilder('server')
        .select(SERVER_SELECT_FIELDS)
        .where('server.id = ANY(:ids)', { ids })
        .getMany(),
      this.farmsService.findAddresses(),
    ]);
    const items = await this.toItems(servers, (s) =>
      farms.some((f) => f.appid === s.appid && f.ip === s.ip),
    );
    return items.sort(
      (a, b) =>
        Number(b.isOnline) - Number(a.isOnline) ||
        (a.rank || Infinity) - (b.rank || Infinity) ||
        a.id - b.id,
    );
  }

  private async toItems(
    servers: Server[],
    isFarm: (server: Server) => boolean,
  ): Promise<ServerItemDto[]> {
    const rankingStats = await this.getLatestRankingStats(
      servers.map((s) => s.id),
    );
    return servers.map((s) => {
      const notCounted = isFarm(s);
      return {
        ...s,
        // a place given before the address was marked lasts until the next rating
        rank: notCounted ? 0 : s.rank,
        country: countryOf(s.ip),
        popularity: rankingStats.get(s.id)?.popularity ?? 0,
        stability: rankingStats.get(s.id)?.stability ?? 0,
        notCounted,
      };
    });
  }

  private async farmIps(appid: number): Promise<string[]> {
    const farms = await this.farmsService.findAddresses(appid);
    return farms.map((f) => f.ip);
  }

  private async getLatestRankingStats(
    serverIds: number[],
  ): Promise<Map<number, { popularity: number; stability: number }>> {
    if (!serverIds.length) return new Map();

    const rows = await this.rankingRepository.query<
      { server_id: number; popularity: number; stability: number }[]
    >(
      `SELECT DISTINCT ON (server_id)
         server_id,
         popularity::float AS popularity,
         stability::float  AS stability
       FROM server_rankings
       WHERE server_id = ANY($1)
         AND calculated_at >= NOW() - INTERVAL '${RANKING_MAX_AGE}'
       ORDER BY server_id, calculated_at DESC`,
      [serverIds],
    );

    return new Map(
      rows.map((r) => [
        r.server_id,
        { popularity: r.popularity, stability: r.stability },
      ]),
    );
  }

  async findMaps(query: QueryServersMapsDto): Promise<ServerMapDto[]> {
    const { appid, minServers = 100 } = query;

    return this.serverRepository.query<ServerMapDto[]>(
      `SELECT map, COUNT(*)::int AS "serverCount"
       FROM servers
       WHERE appid = $1
         AND last_seen_at >= NOW() - INTERVAL '${HIDE_AFTER}'
         AND ip <> ALL($3::text[])
       GROUP BY map
       HAVING COUNT(*) >= $2
       ORDER BY "serverCount" DESC`,
      [appid, minServers, await this.farmIps(appid)],
    );
  }

  async findFilters({
    appid,
  }: QueryServersFiltersDto): Promise<ServerFiltersDto> {
    const rows = await this.serverRepository.query<FilterRow[]>(
      `SELECT ip, map, LOWER(map) AS "mapKey", gametype_raw AS gametype
       FROM servers
       WHERE appid = $1 AND is_online AND ip <> ALL($2::text[])`,
      [appid, await this.farmIps(appid)],
    );
    return countFilters(appid, rows, regionOf, Date.now());
  }

  async findOne(id: number): Promise<ServerDetailDto> {
    const server = await this.serverRepository
      .createQueryBuilder('server')
      .select([...SERVER_SELECT_FIELDS, 'server.createdAt'])
      .where('server.id = :id', { id })
      .getOne();

    if (!server) {
      throw new NotFoundException(`Server with id ${id} not found`);
    }

    const [rankingStats, notCounted] = await Promise.all([
      this.getLatestRankingStats([id]),
      this.farmsService.findNotCounted(server.appid, server.ip),
    ]);
    const stats = rankingStats.get(id);

    return {
      ...server,
      rank: notCounted ? 0 : server.rank, // as in the list
      country: countryOf(server.ip),
      popularity: stats?.popularity ?? 0,
      stability: stats?.stability ?? 0,
      notCounted,
    };
  }

  async findInsights(id: number): Promise<ServerInsightsDto> {
    const server = await this.serverRepository.findOneBy({ id });
    if (!server) {
      throw new NotFoundException(`Server with id ${id} not found`);
    }

    const [hours, records, [limit], rankedServers] = await Promise.all([
      // a row for each hour that the game was collected in, also when the server had no players;
      // the hours before the server was first seen are not its data
      this.serverRepository.query<HourRow[]>(
        `SELECT g.hour, g.samples, COALESCE(h.players_sum, 0) AS "playersSum"
         FROM game_hourly g
         LEFT JOIN online_hourly h ON h.server_id = $1 AND h.hour = g.hour
         WHERE g.appid = $2
           AND g.samples > 0
           AND g.hour >= GREATEST(DATE_TRUNC('hour', NOW()) - INTERVAL '28 days', $3::timestamptz)
         ORDER BY g.hour`,
        [id, server.appid, server.createdAt],
      ),
      // online_daily ends yesterday, online_raw keeps the last 48 hours
      this.serverRepository.query<{ players: number; day: string }[]>(
        `SELECT players, TO_CHAR(day, 'YYYY-MM-DD') AS day
         FROM (
           SELECT players_max AS players, day FROM online_daily WHERE server_id = $1
           UNION ALL
           SELECT players, (recorded_at AT TIME ZONE 'UTC')::date FROM online_raw WHERE server_id = $1
         ) points
         ORDER BY players DESC, day ASC
         LIMIT 1`,
        [id],
      ),
      this.serverRepository.query<{ changed: boolean | null }[]>(
        `SELECT MIN(max_players) <> MAX(max_players) AS changed
         FROM online_raw
         WHERE server_id = $1`,
        [id],
      ),
      this.serverRepository
        .createQueryBuilder('server')
        .where('server.appid = :appid AND server.rank > 0', {
          appid: server.appid,
        })
        .getCount(),
    ]);

    const now = Date.now();
    return {
      activity: activityOf(
        hours,
        limit.changed ? null : server.maxPlayers,
        now,
      ),
      passport: {
        rankedServers,
        average7d: averageOf(hours, now, 0),
        averagePrevious7d: averageOf(hours, now, 7),
        record: records[0] ?? null,
        trackedSince: server.createdAt.toISOString(),
      },
      details: readDetails(server.appid, server.gametypeRaw, now),
    };
  }

  async findChart(
    id: number,
    query: ServerChartQueryDto,
  ): Promise<ServerChartResponseDto> {
    const exists = await this.serverRepository.existsBy({ id });
    if (!exists) {
      throw new NotFoundException(`Server with id ${id} not found`);
    }

    const { period } = query;

    let sql: string;

    if (period === '24h') {
      sql = `
        WITH ${last24hPoints(slotOf('NOW()'))}
        SELECT
          TO_CHAR(slot AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS time,
          CASE WHEN collected THEN COALESCE(players, 0) END AS players
        FROM points
        ORDER BY slot ASC
      `;
    } else {
      const intervalMap: Record<string, string> = {
        '3d': '3 days',
        '7d': '7 days',
        '30d': '30 days',
      };
      const interval = intervalMap[period];
      sql = `
        WITH slots AS (
          SELECT generate_series(
            date_trunc('hour', NOW() - INTERVAL '${interval}'),
            date_trunc('hour', NOW()) - INTERVAL '1 hour',
            INTERVAL '1 hour'
          ) AS slot
        )
        SELECT
          TO_CHAR(slots.slot AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS time,
          -- a collection without the server counts as 0 players, so divide by the collections of its game that hour;
          -- no game_hourly row = no collection (or the last hour is not rolled up yet): null
          (COALESCE(h.players_sum, 0)::numeric / g.samples)::int AS players
        FROM slots
        LEFT JOIN game_hourly g
          ON g.hour = slots.slot
          AND g.appid = (SELECT appid FROM servers WHERE id = $1)
        LEFT JOIN online_hourly h
          ON h.hour = slots.slot
          AND h.server_id = $1
        ORDER BY slots.slot ASC
      `;
    }

    const rows = await this.serverRepository.query<
      { time: string; players: number | null }[]
    >(sql, [id]);

    return { points: rows };
  }

  async findRankChart(
    id: number,
    query: ServerRankHistoryQueryDto,
  ): Promise<ServerRankChartResponseDto> {
    const exists = await this.serverRepository.existsBy({ id });
    if (!exists) {
      throw new NotFoundException(`Server with id ${id} not found`);
    }

    const days = parseInt(query.period);
    const sql = `
      WITH period AS (
        SELECT NOW() - INTERVAL '${days} days' AS date_from
      ),
      daily AS (
        SELECT DISTINCT ON (DATE_TRUNC('day', calculated_at))
          DATE_TRUNC('day', calculated_at) AS day,
          uptime_ratio
        FROM server_rankings
        WHERE server_id = $1
          AND calculated_at >= DATE_TRUNC('day', (SELECT date_from FROM period))
        ORDER BY DATE_TRUNC('day', calculated_at), calculated_at DESC
      ),
      slots AS (
        SELECT generate_series(
          DATE_TRUNC('day', (SELECT date_from FROM period)),
          DATE_TRUNC('day', NOW()),
          INTERVAL '1 day'
        ) AS day
      )
      SELECT
        s.day           AS time,
        r.rank          AS rank,
        r.score         AS score,
        d.uptime_ratio  AS "uptimeRatio"
      FROM slots s
      -- rating v2, the same row the Worker copies to servers.rank; daily uptime is kept only with rating v1
      LEFT JOIN server_rankings_v2 r ON r.server_id = $1 AND r.calculated_at = s.day
      LEFT JOIN daily d ON d.day = s.day
      ORDER BY s.day ASC
    `;

    const rows = await this.rankingRepository.query<
      {
        time: Date;
        rank: number | null;
        score: string | null;
        uptimeRatio: string | null;
      }[]
    >(sql, [id]);

    return {
      points: rows.map((r) => ({
        time: new Date(r.time).toISOString(),
        rank: toNumberOrNull(r.rank),
        score: toNumberOrNull(r.score),
        uptimeRatio: toNumberOrNull(r.uptimeRatio),
      })),
    };
  }

  async findUptimeChart(
    id: number,
    query: ServerHistoryQueryDto,
  ): Promise<ServerUptimeChartResponseDto> {
    const exists = await this.serverRepository.existsBy({ id });
    if (!exists) {
      throw new NotFoundException(`Server with id ${id} not found`);
    }

    let sql: string;

    if (query.period === '24h') {
      sql = `
        WITH ${last24hPoints("DATE_TRUNC('hour', NOW())")},
        hourly AS (
          SELECT
            DATE_TRUNC('hour', slot) AS hour,
            COUNT(players)::numeric
              / NULLIF(COUNT(*) FILTER (WHERE collected), 0) AS uptime_ratio
          FROM points
          GROUP BY 1
        )
        SELECT
          hour              AS time,
          uptime_ratio      AS "uptimeRatio",
          1 - uptime_ratio  AS "downtimeRatio"
        FROM hourly
        ORDER BY hour ASC
      `;
    } else {
      const days = parseInt(query.period);
      sql = `
        WITH period AS (
          SELECT NOW() - INTERVAL '${days} days' AS date_from
        ),
        daily AS (
          SELECT DISTINCT ON (DATE_TRUNC('day', calculated_at))
            DATE_TRUNC('day', calculated_at) AS day,
            uptime_ratio
          FROM server_rankings
          WHERE server_id = $1
            AND calculated_at >= DATE_TRUNC('day', (SELECT date_from FROM period))
          ORDER BY DATE_TRUNC('day', calculated_at), calculated_at DESC
        ),
        slots AS (
          SELECT generate_series(
            DATE_TRUNC('day', (SELECT date_from FROM period)),
            DATE_TRUNC('day', NOW()),
            INTERVAL '1 day'
          ) AS day
        )
        SELECT
          -- the ranking is calculated right after midnight from the 24 hours before it
          s.day - INTERVAL '1 day' AS time,
          d.uptime_ratio      AS "uptimeRatio",
          1 - d.uptime_ratio  AS "downtimeRatio"
        FROM slots s
        LEFT JOIN daily d ON d.day = s.day
        ORDER BY s.day ASC
      `;
    }

    const rows = await this.rankingRepository.query<
      {
        time: Date;
        uptimeRatio: string | null;
        downtimeRatio: string | null;
      }[]
    >(sql, [id]);

    return {
      points: rows.map((r) => ({
        time: new Date(r.time).toISOString(),
        uptimeRatio: toNumberOrNull(r.uptimeRatio),
        downtimeRatio: toNumberOrNull(r.downtimeRatio),
      })),
    };
  }

  async findForecast(id: number): Promise<ForecastResponseDto> {
    const exists = await this.serverRepository.existsBy({ id });
    if (!exists) {
      throw new NotFoundException(`Server with id ${id} not found`);
    }
    return this.seriesService.findForecast('server', id);
  }

  async findFlags(id: number): Promise<FlagsResponseDto> {
    const exists = await this.serverRepository.existsBy({ id });
    if (!exists) {
      throw new NotFoundException(`Server with id ${id} not found`);
    }
    return this.seriesService.findFlags('server', id);
  }
}
