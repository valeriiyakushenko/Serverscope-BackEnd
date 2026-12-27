import { Injectable } from '@nestjs/common';
import { DataSource, QueryFailedError } from 'typeorm';
import { NotCountedTotalsDto } from './farms.dto';
import { FarmMark, hasFarms, NotCounted, notCountedOf } from './farms';

const UNDEFINED_TABLE = '42P01';
const HOUR_MS = 3_600_000;

// Reads what the Worker knows about farms. An older Worker has no such tables and columns: then nothing is left out
@Injectable()
export class FarmsService {
  constructor(private readonly dataSource: DataSource) {}

  /** The addresses that are farms now: of one game, or of all games without appid */
  findAddresses(appid?: number): Promise<{ appid: number; ip: string }[]> {
    return this.readMarks(
      `SELECT DISTINCT appid, ip FROM farm_marks
       WHERE ($1::int IS NULL OR appid = $1) AND started_at <= NOW() AND NOW() < until`,
      [appid ?? null],
    );
  }

  /** null = the servers of this address are counted */
  async findNotCounted(appid: number, ip: string): Promise<NotCounted | null> {
    const marks = await this.readMarks<FarmMark>(
      `SELECT started_at AS "startedAt", until, reason, slots, servers_sum AS "serversSum",
              players_sum::float8 AS "playersSum", players_max AS "playersMax"
       FROM farm_marks
       WHERE appid = $1 AND ip = $2 AND started_at <= NOW()
       ORDER BY until DESC`,
      [appid, ip],
    );
    const inForce = marks.length > 0 && marks[0].until.getTime() > Date.now();
    return inForce ? notCountedOf(ip, marks) : null;
  }

  /**
   * What the last collection left out of the players and servers of the game. null = not counted: a game without farms,
   * a failure of the Worker, or a Worker that does not leave farms out yet, so they are still in the game's own numbers
   */
  async findTotals(appid: number): Promise<NotCountedTotalsDto | null> {
    // to_jsonb reads a missing column as null.
    // atLeast: after a complete list every online server was in it; after a cut one, the servers missing from it stay
    // online with an older time
    const rows = await this.dataSource.query<NotCountedTotalsDto[]>(
      `SELECT servers, players, (
         SELECT COALESCE(MIN(last_seen_at) < MAX(last_seen_at), false)
         FROM servers
         WHERE appid = $1 AND is_online
       ) AS "atLeast"
       FROM (
         SELECT (to_jsonb(g) ->> 'farm_servers')::int AS servers,
                (to_jsonb(g) ->> 'farm_players')::int AS players
         FROM games g
         WHERE g.appid = $1
           AND EXISTS (SELECT 1 FROM storage_state WHERE name = 'farms_excluded')
       ) totals
       WHERE servers IS NOT NULL`,
      [appid],
    );
    return rows[0] ?? null;
  }

  /**
   * The first hour whose maps were collected without farms; null = no such limit.
   * Until the past was cleaned, the Worker did not know the older marks. That was done during the hour that starts at
   * farms_history_end, so the maps of this hour are still mixed and the next one is the first clean one
   */
  async findMapsStart(appid: number): Promise<Date | null> {
    if (!hasFarms(appid)) return null;
    const rows = await this.dataSource.query<{ name: string; time: Date }[]>(
      `SELECT name, done_until AS time FROM storage_state
       WHERE name IN ('farms_excluded', 'farms_history_end')`,
    );
    const timeOf = (name: string) => rows.find((r) => r.name === name)?.time;
    const excluded = timeOf('farms_excluded');
    const history = timeOf('farms_history_end');
    if (!excluded || !history) return excluded ?? null;
    return new Date(Math.max(excluded.getTime(), history.getTime() + HOUR_MS));
  }

  private async readMarks<T>(sql: string, params: unknown[]): Promise<T[]> {
    try {
      return await this.dataSource.query<T[]>(sql, params);
    } catch (error) {
      if (
        error instanceof QueryFailedError &&
        (error.driverError as { code?: string }).code === UNDEFINED_TABLE
      ) {
        return [];
      }
      throw error;
    }
  }
}
