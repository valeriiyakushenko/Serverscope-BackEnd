import { Repository } from 'typeorm';
import { FarmsService } from '../farms/farms.service';
import { SeriesService } from '../series/series.service';
import { Game } from './games.entity';
import { GamesService } from './games.service';

describe('games with farms', () => {
  const start = new Date('2026-12-28T10:00:00Z');
  const totals = { servers: 5512, players: 118_260, atLeast: true };
  const query = jest.fn();
  const findMapsStart = jest.fn().mockResolvedValue(start);
  const findTotals = jest.fn().mockResolvedValue(totals);
  const service = new GamesService(
    {
      findOne: jest.fn().mockResolvedValue({ players: 50, servers: 9 }),
      query,
    } as unknown as Repository<Game>,
    {} as SeriesService,
    { findMapsStart, findTotals } as unknown as FarmsService,
  );
  const calls = () => query.mock.calls as [string, unknown[]][];

  beforeEach(() => query.mockReset());

  it('shows what is not counted next to the numbers of the game, not subtracted', async () => {
    expect(await service.findOne(730)).toEqual({
      players: 50,
      servers: 9,
      notCounted: totals,
    });
    expect(await service.findByAppid(730)).not.toHaveProperty('notCounted');
  });

  it('starts the maps at the first hour without farms, the regions as before', async () => {
    query
      .mockResolvedValueOnce([{ from: start, collections: 4 }])
      .mockResolvedValueOnce([]);
    expect(await service.findMaps(730, {})).toEqual({
      from: start.toISOString(),
      data: [],
    });
    expect(calls().map(([, params]) => params[2])).toEqual([start, start]);

    query.mockReset();
    query
      .mockResolvedValueOnce([{ from: start, collections: 4 }])
      .mockResolvedValueOnce([]);
    await service.findRegions(730, {});
    expect(calls().map(([, params]) => params[2])).toEqual([null, null]);
    expect(calls()[1][0]).toContain('HAVING SUM(servers_sum) > 0');
  });

  it('starts the history of these games on 18 November 2026', async () => {
    query.mockResolvedValue([]);
    await service.findChart(730, { period: '90d' });
    await service.findChart(440, { period: '90d' });
    expect(calls().map(([, params]) => params[2])).toEqual([
      new Date('2026-11-18T08:00:00Z'),
      null,
    ]);
  });
});
