// The text of a page for visitors and bots without JavaScript, put into the index.html of the website.
// Pure functions. Everything that comes from the database goes through escapeHtml: strangers choose the names of servers

export interface PageContent {
  /** Without the name of the site. null = the page keeps the title and the description of index.html */
  title: string | null;
  description: string | null;
  /** null = no canonical address: the page does not exist */
  canonical: string | null;
  noindex: boolean;
  /** Ready HTML; empty = the page has no text of its own */
  text: string;
}

export interface GameRow {
  appid: number;
  name: string;
  servers: number;
  players: number;
}

export interface ServerRow {
  id: number;
  ip: string;
  gamePort: number;
  name: string | null;
  rank: number;
  players: number;
  maxPlayers: number;
}

export interface ServerFacts extends ServerRow {
  game: { appid: number; name: string };
  map: string | null;
  notCounted: boolean;
  average7d: number | null;
  record: { players: number; day: string } | null;
}

const ENTITIES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/** Safe both in a text and in a quoted attribute */
export const escapeHtml = (text: string): string =>
  text.replace(/[&<>"']/g, (char) => ENTITIES[char]);

const count = (n: number | null): string =>
  (n ?? 0).toLocaleString('en-US', { maximumFractionDigits: 1 });

const online = (s: ServerRow): string =>
  `${count(s.players)}/${count(s.maxPlayers)}`;

const addressOf = (s: ServerRow): string => `${s.ip}:${s.gamePort}`;

/** Some servers have an empty name */
export const serverName = (s: ServerRow): string =>
  s.name?.trim() || addressOf(s);

const link = (href: string, text: string): string =>
  `<a href="${escapeHtml(href)}">${escapeHtml(text)}</a>`;

const MENU = `<nav>
<a class="server-text-logo" href="/"><img src="/favicon.svg" alt="" width="28" height="28">Serverscope</a>
<ul><li><a href="/">Home</a></li><li><a href="/games">Games</a></li><li><a href="/charts">Charts</a></li></ul>
</nav>`;

const page = (kind: string, ...parts: string[]): string =>
  [
    `<div id="server-text" data-page="${kind}">`,
    MENU,
    '<main>',
    ...parts.filter(Boolean),
    '</main>',
    '</div>',
  ].join('\n');

const totals = (servers: number, players: number): string =>
  `<ul class="server-text-totals"><li>${count(servers)} Servers</li><li>${count(players)} Players</li></ul>`;

interface ListRow {
  place: string;
  href: string;
  name: string;
  players: string;
}

// The place is a text and not the number of <ol>: a server without a rank has none
const list = (title: string, rows: ListRow[]): string =>
  rows.length === 0
    ? ''
    : [
        `<h2>${escapeHtml(title)}</h2>`,
        '<ul class="server-text-list">',
        ...rows.map(
          (row) =>
            `<li><b>${escapeHtml(row.place)}</b> ${link(row.href, row.name)} <span>${escapeHtml(row.players)}</span></li>`,
        ),
        '</ul>',
      ].join('\n');

const gamesText = (games: GameRow[], title: string): string =>
  totals(
    games.reduce((sum, game) => sum + (game.servers || 0), 0),
    games.reduce((sum, game) => sum + (game.players || 0), 0),
  ) +
  '\n' +
  list(
    title,
    games.map((game, i) => ({
      place: String(i + 1),
      href: `/games/${game.appid}`,
      name: game.name,
      players: `${count(game.players)} players`,
    })),
  );

export const homeText = (games: GameRow[]): string =>
  page(
    'home',
    '<p class="server-text-label">ADVANCED SERVER ANALYTICS</p>',
    '<h1>Find the right server with real time data that is always up to date</h1>',
    gamesText(games, 'Popular Games'),
  );

export const gamesPageText = (games: GameRow[]): string =>
  page(
    'games',
    '<h1>Find your perfect server</h1>',
    '<p class="server-text-lead">Thousands of servers online. Real-time data. Live players.</p>',
    gamesText(games, 'Games'),
  );

export const gameText = (game: GameRow, servers: ServerRow[]): string =>
  page(
    'game',
    `<h1>${escapeHtml(game.name)} Game Servers</h1>`,
    totals(game.servers, game.players),
    list(
      'Top servers by rank',
      servers.map((server) => ({
        place: server.rank ? String(server.rank) : '—',
        href: `/servers/${server.id}`,
        name: serverName(server),
        players: online(server),
      })),
    ),
  );

export function serverText(server: ServerFacts): string {
  const { game, rank, map, average7d, record } = server;
  const place = server.notCounted ? 'Not ranked' : rank ? `#${rank}` : '—';
  const facts: [string, string | null][] = [
    ['Game', link(`/games/${game.appid}`, game.name)],
    ['Players', online(server)],
    ['Rank', place],
    ['Map', map && escapeHtml(map)],
    // null = no data, which is not 0: the row is left out
    ['Average, 7 days', average7d === null ? null : count(average7d)],
    [
      'Record',
      record && `${count(record.players)} on ${escapeHtml(record.day)}`,
    ],
    ['Address', escapeHtml(addressOf(server))],
  ];
  return page(
    'server',
    `<h1>${escapeHtml(serverName(server))}</h1>`,
    '<dl class="server-text-facts">',
    ...facts
      .filter(([, value]) => value)
      .map(
        ([label, value]) =>
          `<div><dt>${label}</dt><dd>${value ?? ''}</dd></div>`,
      ),
    '</dl>',
  );
}

const ROOT = '<div id="root">';
const HEAD_END = '</head>';

// A page replaces the tags of index.html instead of adding second ones: bots and browsers read the first
const dropTags = (html: string, names: string): string =>
  html.replace(
    new RegExp(
      `[ \\t]*<meta\\s[^>]*(?:name|property)="(?:${names})"[^>]*>\\n?`,
      'g',
    ),
    '',
  );

export function insertPage(index: string, content: PageContent): string {
  if (!index.includes(ROOT) || !index.includes(HEAD_END)) {
    throw new Error('index.html of the website has no place for the text');
  }
  const { title, description, canonical, noindex, text } = content;
  const head: string[] = [];
  let html = index;

  if (title !== null) {
    html = dropTags(html, 'og:title').replace(
      /[ \t]*<title>[^<]*<\/title>\n?/g,
      '',
    );
    head.push(
      `<title>${escapeHtml(title)} | Serverscope</title>`,
      `<meta property="og:title" content="${escapeHtml(title)}">`,
    );
  }
  if (description !== null) {
    html = dropTags(html, 'description|og:description');
    head.push(
      `<meta name="description" content="${escapeHtml(description)}">`,
      `<meta property="og:description" content="${escapeHtml(description)}">`,
    );
  }
  if (canonical !== null) {
    html = dropTags(html, 'og:url');
    head.push(
      `<meta property="og:url" content="${escapeHtml(canonical)}">`,
      `<link rel="canonical" href="${escapeHtml(canonical)}">`,
    );
  }
  if (noindex) head.push('<meta name="robots" content="noindex">');

  // Functions, because "$&" and "$'" in a plain replacement are commands, and the name of a server may have them.
  // The text stands before the root of the app: React clears the root as soon as it starts
  return html
    .replace(
      HEAD_END,
      () => `${head.map((tag) => `  ${tag}\n`).join('')}</head>`,
    )
    .replace(ROOT, () => (text ? `${text}\n  ${ROOT}` : ROOT));
}

export const sitemapXml = (urls: string[]): string =>
  [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...urls.map((url) => `  <url><loc>${escapeHtml(url)}</loc></url>`),
    '</urlset>',
    '',
  ].join('\n');
