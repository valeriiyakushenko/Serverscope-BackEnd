import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { FlagsResponseDto, ForecastResponseDto } from './series.dto';
import {
  FlagRow,
  ForecastRow,
  SeriesType,
  SHOWN_HOURS,
  forecastPoints,
  groupFlags,
} from './series';

// Forecasts and anomaly flags have the same shape for a game (id = appid) and a server (id = servers.id)
@Injectable()
export class SeriesService {
  constructor(private readonly dataSource: DataSource) {}

  async findForecast(
    type: SeriesType,
    id: number,
  ): Promise<ForecastResponseDto> {
    // a forecast is made once a day, a few minutes after midnight UTC: the extra hour keeps yesterday's until then
    const rows = await this.dataSource.query<ForecastRow[]>(
      `SELECT model, made_at AS "madeAt", players
       FROM forecasts
       WHERE series_type = $1 AND series_id = $2
         AND made_at = (
           SELECT MAX(made_at) FROM forecasts
           WHERE series_type = $1 AND series_id = $2
         )
         AND made_at > NOW() - $3 * INTERVAL '1 hour'`,
      [type, id, SHOWN_HOURS[type] + 1],
    );
    return {
      madeAt: rows[0]?.madeAt.toISOString() ?? null,
      points: forecastPoints(type, rows),
    };
  }

  async findFlags(type: SeriesType, id: number): Promise<FlagsResponseDto> {
    // the window ends on the last day the Worker checked: every checked day has flags of some server
    const [{ from, to }] = await this.dataSource.query<
      { from: string | null; to: string | null }[]
    >(
      `SELECT (MAX(day) - 6)::text AS "from", MAX(day)::text AS "to" FROM anomaly_flags`,
    );
    const rows = await this.dataSource.query<FlagRow[]>(
      `SELECT day::text AS day, rule, cls AS class, reason, value
       FROM anomaly_flags
       WHERE series_type = $1 AND series_id = $2 AND day BETWEEN $3 AND $4
       ORDER BY day DESC, rule`,
      [type, id, from, to],
    );
    return { from, to, flags: groupFlags(rows) };
  }
}
