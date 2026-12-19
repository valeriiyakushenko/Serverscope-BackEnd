import { Repository } from 'typeorm';
import { SeriesService } from '../series/series.service';
import { Game } from './games.entity';
import { GamesService } from './games.service';

describe('fast growing servers', () => {
  const query = jest.fn();
  const service = new GamesService(
    {
      findOne: jest.fn().mockResolvedValue({ appid: 440 }),
      query,
    } as unknown as Repository<Game>,
    {} as SeriesService,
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
});
