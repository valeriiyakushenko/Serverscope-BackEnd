// A farm is an address (one IP in one game) whose servers report invented players. The Worker marks it for a week from
// the last sign and leaves its servers out of the totals, charts and ratings. Pure rules, kept free of the database.

/** The games that can have farms */
const FARM_GAMES = [240, 730];

// the first hour of game_hourly without farms: the hours before it cannot be cleaned
const HISTORY_START = new Date('2026-11-18T08:00:00Z');

export const hasFarms = (appid: number): boolean => FARM_GAMES.includes(appid);

/** Hours of the game before this moment are not shown; null = all of them are */
export const historyStart = (appid: number): Date | null =>
  hasFarms(appid) ? HISTORY_START : null;

export interface FarmMark {
  startedAt: Date;
  until: Date;
  reason: string;
  /** Sums of what fired last: one collection (slots = 1) or all collections of a UTC day */
  slots: number;
  serversSum: number;
  playersSum: number;
  /** The most players on one server; null when a whole day fired */
  playersMax: number | null;
}

export interface NotCounted {
  reason: string;
  since: string;
  lastSeenAt: string;
  until: string;
}

const DAY_MS = 24 * 3_600_000;
const whole = (n: number): string => Math.round(n).toLocaleString('en-US');

function reasonText(ip: string, mark: FarmMark): string {
  // an address does not have the same number of servers in every collection of a day, so the average can be a fraction
  const servers = whole(mark.serversSum / mark.slots);
  const players = whole(mark.playersSum / mark.serversSum);
  const mixed = 'Groups of real servers have busy and empty ones.';
  switch (mark.reason) {
    case 'max':
      return `A server at ${ip} reported ${whole(mark.playersMax ?? 0)} players, more than a server of this game can hold.`;
    case 'many':
      return `${servers} servers are listed at ${ip} at the same time, far more than one host of this game usually runs.`;
    case 'full':
    case 'small_full':
      return `${servers} servers at ${ip} averaged ${players} players each at the same time. ${mixed}`;
    case 'day_full':
      return `${servers} servers at ${ip} averaged ${players} players each over a whole day. ${mixed}`;
    case 'day_one':
      return `${servers} servers at ${ip} held about 1 player each for a whole day.`;
    default: // a rule that this version does not know yet
      return `Unusual player numbers at ${ip}.`;
  }
}

/** marks of one address, the latest end first; the first one is in force */
export function notCountedOf(ip: string, marks: FarmMark[]): NotCounted {
  const [mark] = marks;
  // a mark can go on in the next one without a gap: the address has been left out since the first of them
  let since = mark.startedAt;
  for (const { startedAt, until } of marks) {
    if (until >= since && startedAt < since) since = startedAt;
  }
  // a mark ends 7 days after a collection that fired, or after the midnight that ends a day that fired
  const days = mark.reason.startsWith('day_') ? 8 : 7;
  return {
    reason: reasonText(ip, mark),
    since: since.toISOString(),
    lastSeenAt: new Date(mark.until.getTime() - days * DAY_MS).toISOString(),
    until: mark.until.toISOString(),
  };
}
