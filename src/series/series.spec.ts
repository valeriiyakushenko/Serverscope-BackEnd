import { FlagRow, forecastPoints, groupFlags } from './series';

const madeAt = new Date('2026-12-17T00:00:00Z');
// every value tells its model and hour: HW168 → 1001…1168, SN168 → 2001…, HW24 → 3001…
const row = (model: string, base: number) => ({
  model,
  madeAt,
  players: Array.from({ length: 168 }, (_, i) => base + i + 1),
});
const HW168 = row('HW168', 1000);
const SN168 = row('SN168', 2000);
const HW24 = row('HW24', 3000);
const SN24 = row('SN24', 4000);

describe('forecastPoints', () => {
  it('takes HW168 for two days of a game and SN168 after them', () => {
    const points = forecastPoints('game', [SN24, HW24, SN168, HW168]);
    expect(points).toHaveLength(168);
    expect(points[0]).toEqual({
      time: '2026-12-17T00:00:00Z',
      players: 1001,
      model: 'HW168',
    });
    expect(points[47]).toMatchObject({ players: 1048, model: 'HW168' });
    expect(points[48]).toEqual({
      time: '2026-12-19T00:00:00Z',
      players: 2049,
      model: 'SN168',
    });
  });

  it('falls back to HW24 and SN168 while a game has little history', () => {
    const points = forecastPoints('game', [SN24, HW24, SN168]);
    expect(points[5]).toMatchObject({ players: 3006, model: 'HW24' });
    expect(points[6]).toMatchObject({ players: 2007, model: 'SN168' });
  });

  it('shows only the first day of a server', () => {
    const points = forecastPoints('server', [SN24, HW24, SN168, HW168]);
    expect(points).toHaveLength(24);
    expect(points[23]).toMatchObject({ players: 3024, model: 'HW24' });
  });

  it('is empty without a fitting model', () => {
    expect(forecastPoints('server', [SN24])).toEqual([]);
    expect(forecastPoints('game', [])).toEqual([]);
  });
});

describe('groupFlags', () => {
  const flag = (day: string, rule: string, cls: FlagRow['class']): FlagRow => ({
    day,
    rule,
    class: cls,
    reason: `${rule} on ${day}`,
    value: { points: 96 },
  });

  it('activates hard from 2 days, soft from 3 and info never', () => {
    const flags = groupFlags([
      flag('2026-12-16', 'drop', 'info'),
      flag('2026-12-16', 'flat', 'hard'),
      flag('2026-12-16', 'spike_up', 'soft'),
      flag('2026-12-15', 'bots', 'soft'),
      flag('2026-12-15', 'drop', 'info'),
      flag('2026-12-15', 'spike_up', 'soft'),
      flag('2026-12-14', 'bots', 'soft'),
      flag('2026-12-14', 'cap', 'hard'),
      flag('2026-12-14', 'drop', 'info'),
      flag('2026-12-13', 'bots', 'soft'),
      flag('2026-12-13', 'flat', 'hard'),
    ]);
    expect(flags.map((f) => [f.rule, f.active])).toEqual([
      ['flat', true],
      ['bots', true],
      ['drop', false],
      ['spike_up', false],
      ['cap', false],
    ]);
    expect(flags[0]).toEqual({
      rule: 'flat',
      class: 'hard',
      active: true,
      days: ['2026-12-16', '2026-12-13'],
      reason: 'flat on 2026-12-16',
      value: { points: 96 },
    });
  });
});
