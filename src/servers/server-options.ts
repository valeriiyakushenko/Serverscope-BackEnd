// Filters of a game that come from the Steam "gametype" text of its servers. Only tags whose meaning is confirmed by
// documentation, game code or the names of the servers are read; the sources are named next to each game.

export interface ServerDetail {
  key: string;
  label: string;
  value: string;
  /** ISO date if the value is a moment, otherwise null */
  time: string | null;
}

interface OptionGroup {
  key: string;
  label: string;
  /** values of one server; tags are lower case */
  read: (tags: string[], now: number) => string[];
  valueLabel: (value: string) => string;
  /** a value of an open set (written by server owners) is offered from 2 servers */
  minServers?: number;
  /** what the page of one server shows instead of the labels of the values */
  details?: (tags: string[], now: number) => ServerDetail[];
}

/** A group with a fixed set of values: tag -> [value, label] */
function byTag(
  key: string,
  label: string,
  values: Record<string, [value: string, label: string]>,
): OptionGroup {
  const labels = new Map(Object.values(values));
  return {
    key,
    label,
    read: (tags) =>
      tags.filter((t) => Object.hasOwn(values, t)).map((t) => values[t][0]),
    valueLabel: (value) => labels.get(value) ?? value,
  };
}

// Modes that owners write into sv_tags by hand. label null = the names and maps of the servers do not confirm the tag:
// it is not offered, but it counts below
type HandModes = Record<string, { label: string | null; tags: string[] }>;

// Some servers list every mode there is, to be found by any search: more than 2 modes say nothing about the server
const MAX_HAND_MODES = 2;

function handModes(modes: HandModes, tags: string[]): string[] {
  const listed = Object.keys(modes).filter((mode) =>
    modes[mode].tags.some((t) => tags.includes(t)),
  );
  if (listed.length > MAX_HAND_MODES) return [];
  return listed.filter((mode) => modes[mode].label !== null);
}

const CSS_MODES: HandModes = {
  deathmatch: {
    label: 'Deathmatch',
    tags: ['dm', 'deathmatch', 'csdm', 'cssdm'],
  },
  gungame: { label: 'Gun Game', tags: ['gungame', 'gg'] },
  surf: { label: 'Surf', tags: ['surf', 'surf_', 'surftimer'] },
  zombie: { label: 'Zombie', tags: ['zm', 'zombie', 'zombiemod', 'ze'] },
  jail: { label: 'Jailbreak', tags: ['jail', 'jailbreak', 'jb'] },
  minigames: { label: 'Minigames', tags: ['mg', 'minigame', 'minigames'] },
  deathrun: { label: 'Deathrun', tags: ['dr', 'deathrun'] },
  hns: { label: 'Hide and Seek', tags: ['hns'] },
  bhop: { label: null, tags: ['bhop'] },
  awp: { label: null, tags: ['awp'] },
  prophunt: { label: null, tags: ['ph', 'prophunt'] },
};

const TF2_MODES: HandModes = {
  mge: { label: 'MGE (1v1)', tags: ['mge', 'mgemod'] },
  jump: { label: 'Jump', tags: ['jump', 'jumpacademy'] },
  surf: { label: 'Surf', tags: ['surf'] },
  vsh: { label: 'Versus Saxton Hale', tags: ['vsh', 'ff2', 'saxton'] },
  zombie: { label: 'Zombie', tags: ['ze', 'zi', 'zm', 'zombie escape'] },
  deathrun: { label: 'Deathrun', tags: ['dr', 'deathrun'] },
  dodgeball: { label: 'Dodgeball', tags: ['dodgeball', 'tfdb'] },
  prophunt: { label: 'Prop Hunt', tags: ['ph', 'prophunt'] },
  trade: { label: null, tags: ['trade', 'trading'] },
  idle: { label: null, tags: ['idle'] },
  jail: { label: null, tags: ['jail', 'jailbreak', 'jb'] },
  deathmatch: { label: null, tags: ['dm', 'deathmatch'] },
};

// Set by the game itself from tf_gamemode_* (tf_gamerules.cpp in Valve's source-sdk-2013)
const TF2_ENGINE_MODES: Record<string, string> = {
  arena: 'Arena',
  cp: 'Control Points',
  ctf: 'Capture the Flag',
  medieval: 'Medieval',
  mvm: 'Mann vs. Machine',
  passtime: 'PASS Time',
  payload: 'Payload',
  pd: 'Player Destruction',
  rd: 'Robot Destruction',
  sd: 'Special Delivery',
  tc: 'Territorial Control',
};

const HOUR = 3600;
const WIPE_AGES: Record<string, { label: string; seconds: number }> = {
  '24h': { label: 'Last 24 hours', seconds: 24 * HOUR },
  '3d': { label: 'Last 3 days', seconds: 72 * HOUR },
  '7d': { label: 'Last 7 days', seconds: 168 * HOUR },
};

// Rust: ms of the last wipe, null if there is no tag or it is in the future
function wipedAt(tags: string[], now: number): number | null {
  const born = tags.find((t) => /^born\d+$/.test(t));
  const time = born === undefined ? NaN : Number(born.slice(4)) * 1000;
  return time > 0 && time <= now ? time : null;
}

const GMOD_NAMES: Record<string, string> = {
  sandbox: 'Sandbox',
  darkrp: 'DarkRP',
  terrortown: 'Trouble in Terrorist Town',
  prop_hunt: 'Prop Hunt',
  zombiesurvival: 'Zombie Survival',
  starwarsrp: 'Star Wars RP',
  militaryrp: 'Military RP',
  scprp: 'SCP-RP',
  murder: 'Murder',
  cinema: 'Cinema',
};

const PVP_PVE = byTag('mode', 'Mode', {
  pvp: ['pvp', 'PvP'],
  pve: ['pve', 'PvE'],
});

const GAMES: Record<number, OptionGroup[]> = {
  // Rust: wiki.facepunch.com/rust/server-browser-tags. The game sends the short form: ^w = weekly, ^m = monthly.
  // born = unix time of the wipe: it matches the wipe date in the names of the servers
  252490: [
    {
      key: 'wiped',
      label: 'Last wipe',
      read: (tags, now) => {
        const time = wipedAt(tags, now);
        if (time === null) return [];
        return Object.keys(WIPE_AGES).filter(
          (value) => now - time <= WIPE_AGES[value].seconds * 1000,
        );
      },
      valueLabel: (value) => WIPE_AGES[value].label,
      details: (tags, now) => {
        const time = wipedAt(tags, now);
        if (time === null) return [];
        const iso = new Date(time).toISOString();
        const value = `${iso.slice(0, 16).replace('T', ' ')} UTC`;
        return [{ key: 'wiped', label: 'Last wipe', value, time: iso }];
      },
    },
    byTag('wipe', 'Wipe schedule', {
      '^w': ['weekly', 'Weekly'],
      '^b': ['biweekly', 'Biweekly'],
      '^m': ['monthly', 'Monthly'],
      weekly: ['weekly', 'Weekly'],
      biweekly: ['biweekly', 'Biweekly'],
      monthly: ['monthly', 'Monthly'],
    }),
    // no tag does not mean PvP: many servers with PvE in the name do not set it
    byTag('mode', 'Mode', { '^p': ['pve', 'PvE'], pve: ['pve', 'PvE'] }),
  ],
  // DayZ: no3rd is disable3rdPerson of the server config; "mod" is on every server that names a mod (Expansion, Trader)
  221100: [
    {
      key: 'view',
      label: 'Perspective',
      read: (tags) => (tags.includes('no3rd') ? ['1pp'] : ['3pp']),
      valueLabel: (value) =>
        value === '1pp' ? 'First person only' : 'Third person allowed',
    },
    {
      key: 'mods',
      label: 'Mods',
      read: (tags) => (tags.includes('mod') ? ['modded'] : ['vanilla']),
      valueLabel: (value) => (value === 'modded' ? 'Modded' : 'No mods'),
    },
  ],
  // Counter-Strike: Source: the names and maps of the servers
  240: [
    {
      key: 'mode',
      label: 'Mode',
      read: (tags) => handModes(CSS_MODES, tags),
      valueLabel: (value) => CSS_MODES[value].label ?? value,
    },
  ],
  // Team Fortress 2: Valve's code, and the names and maps of the servers
  440: [
    {
      key: 'mode',
      label: 'Mode',
      read: (tags) => [
        ...tags.filter((t) => Object.hasOwn(TF2_ENGINE_MODES, t)),
        ...handModes(TF2_MODES, tags),
      ],
      valueLabel: (value) =>
        TF2_ENGINE_MODES[value] ?? TF2_MODES[value].label ?? value,
    },
  ],
  // Garry's Mod: gm: is the folder of the gamemode, any owner can add a new one
  4000: [
    {
      key: 'mode',
      label: 'Gamemode',
      read: (tags) =>
        tags.flatMap((t) => /^gm:([^:]+)$/.exec(t)?.slice(1) ?? []),
      valueLabel: (value) =>
        Object.hasOwn(GMOD_NAMES, value) ? GMOD_NAMES[value] : value,
      minServers: 2,
    },
  ],
  // Unturned: Provider.cs of the game writes PVP/PVE and the abbreviation of the difficulty
  304930: [
    PVP_PVE,
    byTag('difficulty', 'Difficulty', {
      ezy: ['easy', 'Easy'],
      nrm: ['normal', 'Normal'],
      hrd: ['hard', 'Hard'],
    }),
  ],
  // V Rising: the settings of the server (clan size, difficulty preset) and the names of the servers
  1604030: [
    PVP_PVE,
    {
      key: 'clan',
      label: 'Clan size',
      read: (tags) =>
        tags.flatMap((t) => /^cs([1-9]\d*)$/.exec(t)?.slice(1) ?? []),
      valueLabel: (value) =>
        value === '1' ? 'Solo' : `Up to ${value} players`,
    },
    byTag('difficulty', 'Difficulty', {
      dif_re: ['relaxed', 'Relaxed'],
      dif_no: ['normal', 'Normal'],
      dif_br: ['brutal', 'Brutal'],
    }),
  ],
  // Arma 3: community.bistudio.com/wiki/STEAMWORKSquery, "Game Type"; Antistasi by the names of the servers
  107410: [
    byTag('mode', 'Game type', {
      tapex: ['apex', 'Apex Protocol'],
      tcoop: ['coop', 'Cooperative'],
      tctf: ['ctf', 'Capture the Flag'],
      tcti: ['cti', 'Capture the Island'],
      tdm: ['dm', 'Deathmatch'],
      tendgame: ['endgame', 'End Game'],
      tescape: ['escape', 'Escape'],
      tkoth: ['koth', 'King of the Hill'],
      tlastman: ['lastman', 'Last Man Standing'],
      tpatrol: ['patrol', 'Combat Patrol'],
      trpg: ['rpg', 'Role-Playing'],
      tsandbox: ['sandbox', 'Sandbox'],
      tsc: ['sc', 'Sector Control'],
      tsupport: ['support', 'Support'],
      tsurvive: ['survive', 'Survival'],
      ttdm: ['tdm', 'Team Deathmatch'],
      tvanguar: ['vanguard', 'Vanguard'],
      twarlord: ['warlords', 'Warlords'],
      tzeus: ['zeus', 'Zeus'],
      tanti: ['antistasi', 'Antistasi'],
    }),
  ],
};

const detail = (key: string, label: string, value: string): ServerDetail => ({
  key,
  label,
  value,
  time: null,
});

const countryNames = new Intl.DisplayNames(['en'], {
  type: 'region',
  fallback: 'none',
});

function dayzDetails(tags: string[]): ServerDetail[] {
  const speed = (tag: string): number | null => {
    const text = tags.find((t) => new RegExp(`^${tag}\\d+(\\.\\d+)?$`).test(t));
    return text === undefined ? null : Number(text.slice(tag.length));
  };
  const times = (n: number): string => `${Number(n.toFixed(2))}x`;
  const details: ServerDetail[] = [];
  const clock = tags.find((t) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t));
  if (clock !== undefined) details.push(detail('clock', 'In-game time', clock));
  const day = speed('etm');
  if (day !== null) {
    details.push(detail('daySpeed', 'Day speed', times(day)));
    // at night the game multiplies both: checked by the clocks of the servers 15 minutes apart
    const night = speed('entm');
    if (night !== null) {
      details.push(detail('nightSpeed', 'Night speed', times(day * night)));
    }
  }
  return details;
}

// sv_location, the flag next to the server in the game (wiki.facepunch.com/gmod/Downloading_a_Dedicated_Server).
// It is a country chosen by the owner, not a language
function gmodDetails(tags: string[]): ServerDetail[] {
  const code = tags
    .find((t) => /^loc:(?!zz)[a-z]{2}$/.test(t)) // zz = unknown
    ?.slice(4)
    .toUpperCase();
  const name =
    code === 'EU'
      ? 'European Union'
      : code && countryNames.of(code === 'UK' ? 'GB' : code);
  return name ? [detail('location', 'Location flag', name)] : [];
}

// Tags that are of use on the page of a server, but not as a filter
const EXTRA_DETAILS: Record<number, (tags: string[]) => ServerDetail[]> = {
  221100: dayzDetails,
  4000: gmodDetails,
};

// Rust joins its short tags (^o^z), Garry's Mod separates tags with spaces; a TF2 tag can contain a space
function tagsOf(appid: number, gametype: string): string[] {
  const text = gametype.toLowerCase();
  const tags =
    appid === 4000
      ? text.split(/[\s,]+/)
      : text
          .split(',')
          .flatMap((t) =>
            t.match(/^(\^[a-z])+$/) ? (t.match(/\^[a-z]/g) ?? []) : [t],
          );
  return tags.map((t) => t.trim());
}

/** Values of each option group of the game for one server, without repeats */
export function readOptions(
  appid: number,
  gametype: string,
  now: number,
): Map<string, Set<string>> {
  const groups = GAMES[appid] ?? [];
  if (gametype.trim() === '') return new Map(); // unknown, not "no such tag"
  const tags = tagsOf(appid, gametype);
  return new Map(groups.map((g) => [g.key, new Set(g.read(tags, now))]));
}

/** The same tags in words, for the page of one server; several values of a group are joined */
export function readDetails(
  appid: number,
  gametype: string,
  now: number,
): ServerDetail[] {
  if (gametype.trim() === '') return [];
  const tags = tagsOf(appid, gametype);
  const groups = (GAMES[appid] ?? []).flatMap((g) => {
    if (g.details) return g.details(tags, now);
    const values = [...new Set(g.read(tags, now))].map((v) => g.valueLabel(v));
    return values.length > 0 ? [detail(g.key, g.label, values.join(', '))] : [];
  });
  return [...groups, ...(EXTRA_DETAILS[appid]?.(tags) ?? [])];
}

/** "wipe:weekly,mode:pve" -> values by key. Several values of one key mean any of them, different keys mean all */
export function parseOptions(options: string): Map<string, Set<string>> {
  const wanted = new Map<string, Set<string>>();
  for (const option of options.split(',').filter(Boolean)) {
    const separator = option.indexOf(':');
    const key = option.slice(0, separator);
    const value = option.slice(separator + 1).toLowerCase();
    wanted.set(key, (wanted.get(key) ?? new Set()).add(value));
  }
  return wanted;
}

export function hasOptions(
  appid: number,
  gametype: string,
  wanted: Map<string, Set<string>>,
  now: number,
): boolean {
  const own = readOptions(appid, gametype, now);
  return [...wanted].every(([key, values]) =>
    [...(own.get(key) ?? [])].some((value) => values.has(value)),
  );
}

export interface FilterRow {
  ip: string;
  map: string;
  /** lower(map) of the database, the same as in the list filter */
  mapKey: string;
  gametype: string;
}

export interface FilterValue {
  value: string;
  servers: number;
}

const add = (counts: Map<string, number>, value: string): void => {
  counts.set(value, (counts.get(value) ?? 0) + 1);
};

// Most common first. A value that every server has filters nothing, so it is left out
function ranked(
  counts: Map<string, number>,
  total: number,
  minServers = 1,
): FilterValue[] {
  return [...counts]
    .filter(([, servers]) => servers >= minServers && servers < total)
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
    .map(([value, servers]) => ({ value, servers }));
}

// In some games (Valheim) the map is the name of the world, different on every server. The list of maps is offered
// only if the maps with 2 servers and more hold this part of the servers
const MIN_SHARED_MAPS = 0.25;

function countMaps(rows: FilterRow[]): FilterValue[] {
  const counts = new Map<string, number>();
  const spellings = new Map<string, Map<string, number>>();
  for (const { map, mapKey } of rows) {
    if (map.trim() === '') continue;
    add(counts, mapKey);
    if (!spellings.has(mapKey)) spellings.set(mapKey, new Map());
    add(spellings.get(mapKey)!, map);
  }
  const maps = ranked(counts, rows.length, 2);
  const shared = maps.reduce((sum, m) => sum + m.servers, 0);
  if (shared < MIN_SHARED_MAPS * rows.length) return [];
  return maps.map(({ value, servers }) => ({
    value: ranked(spellings.get(value)!, Infinity)[0].value, // the most common spelling
    servers,
  }));
}

export interface ServerFilters {
  regions: FilterValue[];
  maps: FilterValue[];
  options: {
    key: string;
    label: string;
    values: (FilterValue & { label: string })[];
  }[];
}

/** Filters of a game with the number of servers for each value; rows are its online servers */
export function countFilters(
  appid: number,
  rows: FilterRow[],
  regionOf: (ip: string) => string | null,
  now: number,
): ServerFilters {
  const regions = new Map<string, number>();
  const options = new Map<string, Map<string, number>>();
  for (const { ip, gametype } of rows) {
    const region = regionOf(ip);
    if (region !== null) add(regions, region);
    for (const [key, values] of readOptions(appid, gametype, now)) {
      if (!options.has(key)) options.set(key, new Map());
      for (const value of values) add(options.get(key)!, value);
    }
  }
  return {
    regions: ranked(regions, rows.length),
    maps: countMaps(rows),
    options: (GAMES[appid] ?? [])
      .map(({ key, label, valueLabel, minServers }) => ({
        key,
        label,
        values: ranked(
          options.get(key) ?? new Map<string, number>(),
          rows.length,
          minServers,
        ).map(({ value, servers }) => ({
          value,
          label: valueLabel(value),
          servers,
        })),
      }))
      .filter((group) => group.values.length > 0),
  };
}
