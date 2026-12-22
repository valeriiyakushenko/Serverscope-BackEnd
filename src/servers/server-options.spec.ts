import {
  countFilters,
  FilterRow,
  hasOptions,
  parseOptions,
  readDetails,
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

describe('readDetails', () => {
  const read = (appid: number, gametype: string) =>
    readDetails(appid, gametype, NOW).map((d) => [d.key, d.value, d.time]);

  it('Rust: the exact time of the wipe instead of its age', () => {
    const born = Date.parse('2026-12-21T09:49:46Z') / 1000;
    expect(
      readDetails(252490, `mp1600,ptrak,^m,^p,EU,born${born},gmrust`, NOW),
    ).toEqual([
      {
        key: 'wiped',
        label: 'Last wipe',
        value: '2026-12-21 09:49 UTC',
        time: '2026-12-21T09:49:46.000Z',
      },
      {
        key: 'wipe',
        label: 'Wipe schedule',
        value: 'Monthly',
        time: null,
      },
      { key: 'mode', label: 'Mode', value: 'PvE', time: null },
    ]);
    // no tag, 0 and a time in the future are not a wipe
    expect(read(252490, 'mp50,gmrust')).toEqual([]);
    expect(read(252490, 'born0')).toEqual([]);
    expect(read(252490, `born${NOW / 1000 + 60}`)).toEqual([]);
  });

  it('DayZ: clock and its speed; at night both speeds are multiplied', () => {
    const tags = 'battleye,no3rd,privHive,lqs0,etm5.000000,entm2.500000,mod';
    expect(read(221100, `${tags},13:01`)).toEqual([
      ['view', 'First person only', null],
      ['mods', 'Modded', null],
      ['clock', '13:01', null],
      ['daySpeed', '5x', null],
      ['nightSpeed', '12.5x', null],
    ]);
    expect(read(221100, 'battleye,etm0.100000,25:00')).toEqual([
      ['view', 'Third person allowed', null],
      ['mods', 'No mods', null],
      ['daySpeed', '0.1x', null],
    ]);
  });

  it('other games', () => {
    expect(read(4000, ' gm:darkrp gmc:rp loc:ru ver:261203')).toEqual([
      ['mode', 'DarkRP', null],
      ['location', 'Russia', null],
    ]);
    expect(read(4000, 'gm:sandbox loc:eu')[1][1]).toBe('European Union');
    expect(read(4000, 'loc:zz')).toEqual([]);
    expect(read(440, 'ctf,mge,nocrits')).toEqual([
      ['mode', 'Capture the Flag, MGE (1v1)', null],
    ]);
    expect(read(221100, '')).toEqual([]);
    expect(read(730, 'empty,secure')).toEqual([]);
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
