import {
  countFilters,
  FilterRow,
  hasOptions,
  parseOptions,
  readOptions,
} from './server-options';

const NOW = Date.parse('2026-12-22T12:00:00Z');
const hoursAgo = (h: number) => NOW / 1000 - h * 3600;
// texts of real servers
const read = (appid: number, gametype: string) =>
  Object.fromEntries(
    [...readOptions(appid, gametype, NOW)].map(([k, v]) => [k, [...v]]),
  );

describe('readOptions', () => {
  it('Rust: wipe age, schedule and PvE from the short tags', () => {
    const tags = (born: number) =>
      `mp800,cp733,ptrak,qp0,$ruk1,v2638,^w,^v,EU,born${born},gmvanilla,ts16,^o^z^p`;
    expect(read(252490, tags(hoursAgo(5)))).toEqual({
      wiped: ['24h', '3d', '7d'],
      wipe: ['weekly'],
      mode: ['pve'],
    });
    expect(read(252490, tags(hoursAgo(100))).wiped).toEqual(['7d']);
    expect(read(252490, 'mp50,^m,modded')).toEqual({
      wiped: [],
      wipe: ['monthly'],
      mode: [],
    });
  });

  it('DayZ: perspective and mods', () => {
    expect(
      read(221100, 'battleye,no3rd,external,privHive,lqs0,mod,11:43'),
    ).toEqual({ view: ['1pp'], mods: ['modded'] });
    expect(read(221100, 'battleye,external,privHive,lqs0,11:43')).toEqual({
      view: ['3pp'],
      mods: ['vanilla'],
    });
    expect(read(221100, '')).toEqual({});
  });

  it('modes written by hand count only when a server lists at most two', () => {
    expect(read(240, 'surf,bhop,startmoney').mode).toEqual(['surf']);
    expect(read(240, 'Deathmatch,csdm,public').mode).toEqual(['deathmatch']);
    expect(read(240, 'surf,bhop,zm,dm,jail').mode).toEqual([]);
    expect(read(240, 'awp,public').mode).toEqual([]);
    expect(read(440, 'cp,nocrits,mge,trade,idle').mode).toEqual(['cp']);
    expect(read(440, 'ctf,mge,1v1').mode).toEqual(['ctf', 'mge']);
  });

  it('other games', () => {
    expect(read(4000, ' gm:darkrp gmws:248302805 gmc:rp loc:ru')).toEqual({
      mode: ['darkrp'],
    });
    expect(read(304930, 'PVE,CHn,HRD,2Pp,WSy,F2P,BEy')).toEqual({
      mode: ['pve'],
      difficulty: ['hard'],
    });
    expect(read(1604030, 'pvp,cs4,ded,std,dif_br')).toEqual({
      mode: ['pvp'],
      clan: ['4'],
      difficulty: ['brutal'],
    });
    expect(read(107410, 'bt,r222,n0,s7,vt,dt,tkoth,g65545,')).toEqual({
      mode: ['koth'],
    });
    expect(read(730, 'empty,secure')).toEqual({});
  });
});

it('hasOptions: any value of one key, all keys', () => {
  const has = (options: string) =>
    hasOptions(1604030, 'pvp,cs4,dif_br', parseOptions(options), NOW);
  expect(has('mode:pvp')).toBe(true);
  expect(has('mode:pvp,clan:2,clan:4')).toBe(true);
  expect(has('mode:pvp,clan:2')).toBe(false);
  expect(has('wipe:weekly')).toBe(false); // a key of another game
});

describe('countFilters', () => {
  const row = (map: string, gametype = '', ip = 'eu'): FilterRow => ({
    ip,
    map,
    mapKey: map.toLowerCase(),
    gametype,
  });
  const region = (ip: string) => (ip === 'relay' ? null : ip.toUpperCase());

  it('counts from the most common, joins spellings of a map', () => {
    const rows = [
      row('Altis', 'tcoop'),
      row('altis', 'tcoop'),
      row('altis', 'tzeus', 'as'),
      row('tanoa', 'tcoop', 'relay'),
    ];
    expect(countFilters(107410, rows, region, NOW)).toEqual({
      regions: [
        { value: 'EU', servers: 2 },
        { value: 'AS', servers: 1 },
      ],
      maps: [{ value: 'altis', servers: 3 }],
      options: [
        {
          key: 'mode',
          label: 'Game type',
          values: [
            { value: 'coop', label: 'Cooperative', servers: 3 },
            { value: 'zeus', label: 'Zeus', servers: 1 },
          ],
        },
      ],
    });
  });

  it('leaves out what filters nothing', () => {
    const empty = { regions: [], maps: [], options: [] };
    const same = [row('World', 'pvp,cs4'), row('World', 'pvp,cs4')];
    expect(countFilters(1604030, same, region, NOW)).toEqual(empty);
    // names of worlds: only 2 servers of 10 share a map
    const worlds = Array.from({ length: 10 }, (_, i) => row(`w${i % 9}`));
    expect(countFilters(892970, worlds, region, NOW)).toEqual(empty);
    expect(countFilters(999, [], region, NOW)).toEqual(empty);
  });
});
