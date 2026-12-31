import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { FarmsService } from '../farms/farms.service';
import { ACTIVE_DAYS } from '../series/series';

// A server is worth a place in search when it had players on 13 of the last 14 days, 3 or more on average,
// and there is no sign of invented players
const DAYS = 14;
const DAYS_WITH_PLAYERS = 13;
const AVERAGE_PLAYERS = 3;
const TOP = 100;

// Of 96 collections in a day. A day with fewer says little about a server, so an earlier day is taken instead of it
const MIN_COLLECTIONS = 48;

interface Period {
  days: string[];
  /** Collections of the game in these days: one without the server adds 0 players */
  collections: number;
}

@Injectable()
export class SearchThresholdService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly farmsService: FarmsService,
  ) {}

  /**
   * true only for a server that surely fails. Without 14 collected days (a new game, a long failure of the
   * collection) nothing is known, and a page must not leave the search because of that
   */
  async isBelow(server: { id: number; appid: number }): Promise<boolean> {
    const period = await this.findPeriod(server.appid);
    if (!period) return false;
    const passed = await this.findPassed(server.appid, period, server.id);
    return passed.length === 0;
  }

  /** The best ranked servers of the game above the threshold */
  async findTop(appid: number): Promise<number[]> {
    const period = await this.findPeriod(appid);
    return period ? this.findPassed(appid, period, null) : [];
  }

  private async findPeriod(appid: number): Promise<Period | null> {
    // online_daily has the days before done_until; when it is old, the Worker has stopped and its days say nothing
    // about today
    const rows = await this.dataSource.query<
      { day: string; collections: number }[]
    >(
      `SELECT (g.hour AT TIME ZONE 'UTC')::date::text AS day, SUM(g.samples)::int AS collections
       FROM storage_state state
       JOIN game_hourly g ON g.appid = $1
         AND g.hour < state.done_until
         AND g.hour >= state.done_until - INTERVAL '30 days'
       WHERE state.name = 'daily' AND state.done_until > NOW() - INTERVAL '2 days'
       GROUP BY 1
       HAVING SUM(g.samples) >= $2
       ORDER BY 1 DESC
       LIMIT $3`,
      [appid, MIN_COLLECTIONS, DAYS],
    );
    if (rows.length < DAYS) return null;
    return {
      days: rows.map((row) => row.day),
      collections: rows.reduce((sum, row) => sum + row.collections, 0),
    };
  }

  // One rule for the sitemap and for noindex. id null = the best ranked servers
  private async findPassed(
    appid: number,
    { days, collections }: Period,
    id: number | null,
  ): Promise<number[]> {
    const farms = await this.farmsService.findAddresses(appid);
    const rows = await this.dataSource.query<{ id: number }[]>(
      `SELECT s.id
       FROM servers s
       CROSS JOIN LATERAL (
         SELECT COUNT(*) FILTER (WHERE players_max > 0) AS days, SUM(players_sum) AS players
         FROM online_daily
         WHERE server_id = s.id AND day = ANY($2::date[])
       ) played
       WHERE s.appid = $1
         AND ${id === null ? 's.rank > 0 AND $7::int IS NULL' : 's.id = $7'}
         AND s.ip <> ALL($3::text[])
         AND played.days >= $4
         AND played.players >= $5
         AND NOT EXISTS (
           SELECT 1 FROM anomaly_flags f
           WHERE f.series_type = 'server' AND f.series_id = s.id AND f.cls = 'hard'
             AND f.day > (SELECT MAX(day) FROM anomaly_flags) - 7
           GROUP BY f.rule
           HAVING COUNT(*) >= $6
         )
       ORDER BY s.rank, s.id
       LIMIT ${TOP}`,
      [
        appid,
        days,
        farms.map((farm) => farm.ip),
        DAYS_WITH_PLAYERS,
        AVERAGE_PLAYERS * collections,
        ACTIVE_DAYS.hard,
        id,
      ],
    );
    return rows.map((row) => row.id);
  }
}
