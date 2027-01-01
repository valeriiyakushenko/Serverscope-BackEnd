// Pure rules on top of the stored forecasts and flags, kept free of the database so they can be tested

export type SeriesType = 'game' | 'server';

// hours of the forecast worth showing: a server's is no better than "same as yesterday" after the first day
export const SHOWN_HOURS: Record<SeriesType, number> = {
  game: 168,
  server: 24,
};

// The models for an hour of the horizon (1 = the first hour), best first: the choice comes from their measured errors.
// HW168 needs 14 days of history, until then HW24 (first hours) and SN168 stand in.
function modelsFor(type: SeriesType, hour: number): string[] {
  if (type === 'server') return ['HW24'];
  if (hour <= 6) return ['HW168', 'HW24'];
  if (hour <= 48) return ['HW168', 'SN168'];
  return ['SN168'];
}

export interface ForecastRow {
  model: string;
  madeAt: Date;
  players: number[]; // one value per hour, the first hour starts at madeAt
}

export interface ForecastPoint {
  time: string;
  players: number;
  model: string;
}

// rows: the models of one series made at the same time. An hour without a fitting model is left out.
export function forecastPoints(
  type: SeriesType,
  rows: ForecastRow[],
): ForecastPoint[] {
  const points: ForecastPoint[] = [];
  for (let hour = 1; hour <= SHOWN_HOURS[type]; hour++) {
    const row = modelsFor(type, hour)
      .map((model) => rows.find((r) => r.model === model))
      .find((r) => r?.players[hour - 1] !== undefined);
    if (!row) continue;
    points.push({
      // written like the times of the online chart, so the two lines can be joined by it
      time: new Date(row.madeAt.getTime() + (hour - 1) * 3_600_000)
        .toISOString()
        .replace('.000Z', 'Z'),
      players: Math.round(row.players[hour - 1]),
      model: row.model,
    });
  }
  return points;
}

export type FlagClass = 'hard' | 'soft' | 'info';

// days of the 7-day window a rule must fire on to be active; info rules only describe an event
export const ACTIVE_DAYS: Record<FlagClass, number> = {
  hard: 2,
  soft: 3,
  info: Infinity,
};

export interface FlagRow {
  day: string;
  rule: string;
  class: FlagClass;
  reason: string;
  value: Record<string, number | string>;
}

export interface Flag {
  rule: string;
  class: FlagClass;
  active: boolean;
  days: string[];
  reason: string;
  value: Record<string, number | string>;
}

// rows: the flags of one series in the window, latest day first. The reason is the one of the latest day.
export function groupFlags(rows: FlagRow[]): Flag[] {
  const flags = new Map<string, Flag>();
  for (const { day, ...row } of rows) {
    const flag = flags.get(row.rule) ?? { ...row, active: false, days: [] };
    flag.days.push(day);
    flag.active = flag.days.length >= ACTIVE_DAYS[flag.class];
    flags.set(row.rule, flag);
  }
  return [...flags.values()].sort(
    (a, b) => Number(b.active) - Number(a.active),
  );
}
