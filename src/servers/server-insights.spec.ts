import { activityOf, averageOf, HourRow } from './server-insights';

const HOUR = 3_600_000;
const NOW = Date.parse('2026-12-22T12:20:00Z'); // Tuesday
const LAST = Date.parse('2026-12-22T12:00:00Z');

// the given number of whole hours before now, as the query returns them
const history = (
  count: number,
  row: (hour: Date) => Partial<HourRow> | null,
): HourRow[] =>
  Array.from({ length: count }, (_, i) => new Date(LAST - (count - i) * HOUR))
    .map((hour) => ({ hour, samples: 4, playersSum: 0, ...row(hour) }))
    .filter(({ hour }) => row(hour) !== null);

const cell = (hours: HourRow[], day: number, hour: number) =>
  activityOf(hours, 100, NOW)?.cells.find(
    (c) => c.day === day && c.hour === hour,
  )?.players;

describe('hours without players and hours without a collection', () => {
  // Mondays, 20:00: 40 players in the last week, nobody in the week before
  const monday20 = (hour: Date) =>
    hour.getUTCDay() === 1 && hour.getUTCHours() === 20;
  const firstWeek = (hour: Date) => hour.getTime() < LAST - 7 * 24 * HOUR;

  it('an hour without players counts as 0', () => {
    const hours = history(14 * 24, (h) =>
      monday20(h) && !firstWeek(h) ? { playersSum: 160 } : {},
    );
    expect(cell(hours, 1, 20)).toBe(20);
    expect(averageOf(hours, NOW, 0)).toBe(0.2); // 160 / (168 * 4)
    expect(averageOf(hours, NOW, 7)).toBe(0);
  });

  it('an hour without a collection does not count', () => {
    const hours = history(14 * 24, (h) =>
      monday20(h) ? (firstWeek(h) ? null : { playersSum: 160 }) : {},
    );
    expect(cell(hours, 1, 20)).toBe(40);
  });

  it('an hour that was never collected has no cell', () => {
    const hours = history(14 * 24, (h) => (monday20(h) ? null : {}));
    expect(cell(hours, 1, 20)).toBeUndefined();
    expect(activityOf(hours, 100, NOW)?.cells).toHaveLength(167);
  });

  it('a partial hour is divided by its collections', () => {
    const hours = history(7 * 24, (h) =>
      monday20(h) ? { samples: 3, playersSum: 120 } : {},
    );
    expect(cell(hours, 1, 20)).toBe(40);
  });
});

describe('activityOf', () => {
  it('needs 7 days of collected hours', () => {
    expect(
      activityOf(
        history(167, () => ({})),
        100,
        NOW,
      ),
    ).toBeNull();
    const week = activityOf(
      history(168, () => ({})),
      100,
      NOW,
    );
    expect(week?.cells).toHaveLength(168);
    expect(week?.cells[0]).toEqual({ day: 1, hour: 0, players: 0 });
    expect(week?.cells[167]).toEqual({ day: 7, hour: 23, players: 0 });
  });

  it('counts hours that are 90% full in the last 7 days only', () => {
    const evening = (sum: number) => (h: Date) =>
      h.getUTCHours() >= 18 && h.getUTCHours() < 21 ? { playersSum: sum } : {};
    const full = (hours: HourRow[], max: number | null = 100) =>
      activityOf(hours, max, NOW)?.fullHoursPerDay;
    expect(full(history(28 * 24, evening(360)))).toBe(3);
    expect(full(history(28 * 24, evening(356)))).toBe(0);
    expect(full(history(28 * 24, evening(360)), 0)).toBeNull();
    // the limit changes
    expect(full(history(28 * 24, evening(360)), null)).toBeNull();
    // 2 days of the week were not collected: still 3 hours per collected day
    const outage = history(28 * 24, (h) =>
      LAST - h.getTime() <= 48 * HOUR ? null : evening(360)(h),
    );
    expect(full(outage)).toBe(3);
  });
});

it('averageOf: null without a collected hour in the week', () => {
  const hours = history(5 * 24, () => ({ playersSum: 8 }));
  expect(averageOf(hours, NOW, 0)).toBe(2);
  expect(averageOf(hours, NOW, 7)).toBeNull();
});
