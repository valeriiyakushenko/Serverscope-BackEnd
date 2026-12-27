import { Repository } from 'typeorm';
import { FarmsService } from '../farms/farms.service';
import { SeriesService } from '../series/series.service';
import { Game } from './games.entity';
import { GamesService } from './games.service';

describe('fast growing servers', () => {
  const query = jest.fn();
  const findAddresses = jest.fn().mockResolvedValue([]);
  const service = new GamesService(
    {
      findOne: jest.fn().mockResolvedValue({ appid: 440 }),
      query,
    } as unknown as Repository<Game>,
    {} as SeriesService,
    { findAddresses } as unknown as FarmsService,
  );

  beforeEach(() => query.mockReset());

  it('has no date before the first calculation', async () => {
    query.mockResolvedValueOnce([{ day: null }]);
    expect(await service.findFastGrowing(440)).toEqual({
      calculatedAt: null,
      data: [],
    });
  });

  it('is empty for a game without rows on the last day of all games', async () => {
    const day = new Date('2026-12-21T00:00:00Z');
    query.mockResolvedValueOnce([{ day }]).mockResolvedValueOnce([]);
    expect(await service.findFastGrowing(440)).toEqual({
      calculatedAt: '2026-12-21T00:00:00.000Z',
      data: [],
    });
    const [[lastDay], [, params]] = query.mock.calls as [string, unknown[]][];
    expect(lastDay).not.toContain('appid');
    expect(params).toEqual([day, 440]);
  });

  it('leaves out an address marked after the calculation, and a game with no other servers', async () => {
    const day = new Date('2026-12-21T00:00:00Z');
    const server = (id: number, ip: string) => ({ id, ip });
    query.mockResolvedValueOnce([{ day }]).mockResolvedValueOnce([
      {
        appid: 440,
        data: [server(1, '192.0.2.1'), server(2, '192.0.2.2')],
      },
      { appid: 240, data: [server(3, '192.0.2.2')] },
    ]);
    findAddresses.mockResolvedValueOnce([
      { appid: 440, ip: '192.0.2.1' },
      { appid: 240, ip: '192.0.2.2' },
    ]);
    const { games } = await service.findAllFastGrowing();
    expect(games).toEqual([{ appid: 440, data: [server(2, '192.0.2.2')] }]);
  });
});
