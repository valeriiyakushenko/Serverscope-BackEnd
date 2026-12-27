import { DataSource, QueryFailedError } from 'typeorm';
import { FarmMark, historyStart, notCountedOf } from './farms';
import { FarmsService } from './farms.service';

const IP = '192.0.2.10';
const mark: FarmMark = {
  startedAt: new Date('2026-12-21T00:00:00Z'),
  until: new Date('2027-01-03T10:15:00Z'),
  reason: 'full',
  slots: 1,
  serversSum: 1200,
  playersSum: 30_600,
  playersMax: 64,
};

describe('why a server is not counted', () => {
  it.each([
    [
      { reason: 'max', playersMax: 1154 },
      `A server at ${IP} reported 1,154 players, more than a server of this game can hold.`,
    ],
    [
      { reason: 'many' },
      `1,200 servers are listed at ${IP} at the same time, far more than one host of this game usually runs.`,
    ],
    [
      { reason: 'full' },
      `1,200 servers at ${IP} averaged 26 players each at the same time. Groups of real servers have busy and empty ones.`,
    ],
    [
      { reason: 'small_full', serversSum: 6, playersSum: 330 },
      `6 servers at ${IP} averaged 55 players each at the same time. Groups of real servers have busy and empty ones.`,
    ],
    [
      // 36.6 servers in a collection on average
      { reason: 'day_full', slots: 95, serversSum: 3477, playersSum: 201_000 },
      `37 servers at ${IP} averaged 58 players each over a whole day. Groups of real servers have busy and empty ones.`,
    ],
    [
      { reason: 'day_one', slots: 96, serversSum: 17_300, playersSum: 17_400 },
      `180 servers at ${IP} held about 1 player each for a whole day.`,
    ],
    [{ reason: 'added_later' }, `Unusual player numbers at ${IP}.`],
  ])('%j', (fields, text) => {
    expect(notCountedOf(IP, [{ ...mark, ...fields }]).reason).toBe(text);
  });

  it('was last seen 7 days before the end, or at the start of the day that fired', () => {
    expect(notCountedOf(IP, [mark])).toMatchObject({
      since: '2026-12-21T00:00:00.000Z',
      lastSeenAt: '2026-12-27T10:15:00.000Z',
      until: '2027-01-03T10:15:00.000Z',
    });
    const until = new Date('2027-01-03T00:00:00Z');
    expect(
      notCountedOf(IP, [{ ...mark, until, reason: 'day_one' }]).lastSeenAt,
    ).toBe('2026-12-26T00:00:00.000Z');
  });
});

it('is not counted since the first of the marks that follow without a gap', () => {
  const span = (from: string, to: string) => ({
    ...mark,
    startedAt: new Date(from),
    until: new Date(to),
  });
  const marks = [
    mark, // from 21 December
    span('2026-12-10T05:00:00Z', '2026-12-21T00:00:00Z'),
    span('2026-12-01T00:00:00Z', '2026-12-10T04:00:00Z'), // an hour without a mark
  ];
  expect(notCountedOf(IP, marks)).toMatchObject({
    since: '2026-12-10T05:00:00.000Z',
    until: '2027-01-03T10:15:00.000Z',
  });
});

it('only the games with farms have a start of the history', () => {
  expect(historyStart(730)?.toISOString()).toBe('2026-11-18T08:00:00.000Z');
  expect(historyStart(240)).toEqual(historyStart(730));
  expect(historyStart(440)).toBeNull();
});

describe('reading the marks', () => {
  const query = jest.fn();
  const service = new FarmsService({ query } as unknown as DataSource);
  const failure = (code: string) =>
    new QueryFailedError('', [], Object.assign(new Error(code), { code }));

  beforeEach(() => query.mockReset());

  it('has no farms while the table does not exist', async () => {
    query.mockRejectedValue(failure('42P01'));
    expect(await service.findAddresses(730)).toEqual([]);
    expect(await service.findNotCounted(730, IP)).toBeNull();
  });

  it('does not hide any other failure', async () => {
    query.mockRejectedValue(failure('42501'));
    await expect(service.findAddresses(730)).rejects.toThrow('42501');
  });

  it('has no totals for a game that is not checked', async () => {
    query.mockResolvedValue([]);
    expect(await service.findTotals(440)).toBeNull();
  });

  it('reads only the marks in force, and totals only after farms are left out', async () => {
    query.mockResolvedValue([]);
    await service.findAddresses(730);
    await service.findTotals(730);
    const [addresses, totals] = (query.mock.calls as [string][]).map(
      ([sql]) => sql,
    );
    expect(addresses).toContain('started_at <= NOW() AND NOW() < until');
    expect(totals).toContain(
      "EXISTS (SELECT 1 FROM storage_state WHERE name = 'farms_excluded')",
    );
  });

  it('counts a server again when its last mark is over', async () => {
    const at = (ms: number) => ({ ...mark, until: new Date(Date.now() + ms) });
    query.mockResolvedValueOnce([at(60_000)]).mockResolvedValueOnce([at(-1)]);
    expect(await service.findNotCounted(730, IP)).not.toBeNull();
    expect(await service.findNotCounted(730, IP)).toBeNull();
  });

  describe('the first hour of the maps', () => {
    const at = (hour: string) => new Date(`2026-12-28T${hour}:00:00Z`);
    const excluded = { name: 'farms_excluded', time: at('10') };
    const history = (hour: string) => ({
      name: 'farms_history_end',
      time: at(hour),
    });

    it.each([
      ['no limit before farms are left out', [], null],
      ['farms left out, the past not cleaned', [excluded], at('10')],
      ['the past cleaned later', [history('15'), excluded], at('16')],
      ['cleaned in the same hour', [excluded, history('10')], at('11')],
      ['cleaned up to an earlier hour', [excluded, history('08')], at('10')],
      ['only the past is cleaned', [history('15')], null],
    ])('%s', async (_, rows, start) => {
      query.mockResolvedValue(rows);
      expect(await service.findMapsStart(730)).toEqual(start);
      expect(await service.findMapsStart(240)).toEqual(start);
    });

    it('is not even read for a game without farms', async () => {
      expect(await service.findMapsStart(440)).toBeNull();
      expect(query).not.toHaveBeenCalled();
    });
  });
});
