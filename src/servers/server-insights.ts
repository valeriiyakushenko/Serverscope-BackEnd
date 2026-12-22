// One hour in which the game was collected. An hour without players has no row in online_hourly: it comes here with
// playersSum 0. An hour without a collection does not come at all: it is no data, not 0 players
export interface HourRow {
  hour: Date;
  /** successful collections of the game in this hour, 1-4 */
  samples: number;
  /** players of the server, summed over the collections; a collection without the server adds 0 */
  playersSum: number;
}

const HOUR = 3_600_000;
const WEEK_HOURS = 7 * 24;
const FULL = 0.9;

const round1 = (n: number): number => Math.round(n * 10) / 10;

// hours of 7 days that end daysAgo days before the current hour
function week(hours: HourRow[], now: number, daysAgo: number): HourRow[] {
  const end = Math.floor(now / HOUR) * HOUR - daysAgo * 24 * HOUR;
  return hours.filter(({ hour }) => {
    const time = hour.getTime();
    return time >= end - WEEK_HOURS * HOUR && time < end;
  });
}

/** Average players over the collections of the hours */
function average(hours: HourRow[]): number {
  const players = hours.reduce((sum, h) => sum + h.playersSum, 0);
  return round1(players / hours.reduce((sum, h) => sum + h.samples, 0));
}

export function averageOf(
  hours: HourRow[],
  now: number,
  daysAgo: number,
): number | null {
  const found = week(hours, now, daysAgo);
  return found.length > 0 ? average(found) : null;
}

export interface Activity {
  cells: { day: number; hour: number; players: number }[];
  fullHoursPerDay: number | null;
}

/**
 * null with less than 7 days of collected hours. maxPlayers null = the limit changes: then the full hours are
 * unknown, because hours keep no limit of their own
 */
export function activityOf(
  hours: HourRow[],
  maxPlayers: number | null,
  now: number,
): Activity | null {
  if (hours.length < WEEK_HOURS) return null;

  const cells = new Map<number, HourRow[]>(); // hour of the week, 0 = Monday 00:00 UTC
  for (const row of hours) {
    const key = ((row.hour.getUTCDay() + 6) % 7) * 24 + row.hour.getUTCHours();
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key)!.push(row);
  }

  const last = week(hours, now, 0);
  return {
    cells: [...cells]
      .sort(([a], [b]) => a - b)
      .map(([key, rows]) => ({
        day: Math.floor(key / 24) + 1,
        hour: key % 24,
        players: average(rows),
      })),
    fullHoursPerDay:
      last.length > 0 && maxPlayers
        ? round1(
            (last.filter((h) => h.playersSum / h.samples >= FULL * maxPlayers)
              .length /
              last.length) *
              24,
          )
        : null,
  };
}
