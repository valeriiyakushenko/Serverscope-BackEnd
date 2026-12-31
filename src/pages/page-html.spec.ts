import {
  escapeHtml,
  gameText,
  homeText,
  insertPage,
  PageContent,
  ServerFacts,
  serverText,
  sitemapXml,
} from './page-html';

const INDEX = `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Serverscope: Steam Game Server Stats and Rankings</title>
  <meta name="description" content="Home description" />
  <meta property="og:type" content="website" />
  <meta property="og:title" content="Serverscope" />
  <meta property="og:description" content="Home description" />
  <meta property="og:url" content="https://serverscope.org/" />
  <meta property="og:image" content="https://serverscope.org/social-preview.png" />
  <script type="module" crossorigin src="/assets/index-abc.js"></script>
</head>

<body>
  <div id="root"></div>
</body>

</html>
`;

const content = (changes: Partial<PageContent>): PageContent => ({
  title: 'Rust Servers',
  description: 'Rust servers ranked',
  canonical: 'https://serverscope.org/games/252490',
  noindex: false,
  text: '<div id="server-text">text</div>',
  ...changes,
});

const server: ServerFacts = {
  id: 5,
  ip: '192.0.2.1',
  gamePort: 28015,
  name: 'Atlas',
  rank: 2,
  players: 1531,
  maxPlayers: 1600,
  game: { appid: 252490, name: 'Rust' },
  map: 'Custom Map',
  notCounted: false,
  average7d: 1518.6,
  record: { players: 2999, day: '2026-12-03' },
};

const times = (html: string, part: string): number =>
  html.split(part).length - 1;

describe('names chosen by strangers', () => {
  const NAME = `<script>alert('x')</script> "A" & </title></head><div id="root"> $& $' $\``;
  const SAFE = escapeHtml(NAME);

  it('escapes every character that HTML could read as a tag, a quote or an entity', () => {
    expect(escapeHtml(`<a href="x" title='y'>&amp;`)).toBe(
      '&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;amp;',
    );
  });

  it.each([
    ['the server page', serverText({ ...server, name: NAME })],
    [
      'the list of a game',
      gameText({ appid: 1, name: 'Rust', servers: 1, players: 1 }, [
        { ...server, name: NAME },
      ]),
    ],
    ['the map', serverText({ ...server, map: NAME })],
  ])('are plain text in %s', (_, text) => {
    expect(text).toContain(SAFE);
    expect(text).not.toContain('<script');
    expect(text).not.toContain('</title>');
  });

  it('do not break the whole page, its title and description', () => {
    const html = insertPage(
      INDEX,
      content({
        title: NAME,
        description: NAME,
        text: serverText({ ...server, name: NAME }),
      }),
    );
    expect(html).toContain(`<title>${SAFE} | Serverscope</title>`);
    expect(html).toContain(`<meta name="description" content="${SAFE}">`);
    expect(html).toContain(`<h1>${SAFE}</h1>`);
    // only the script of the website, one head and one root
    expect(times(html, '<script')).toBe(1);
    expect(times(html, '</head>')).toBe(1);
    expect(times(html, '<div id="root">')).toBe(1);
    expect(times(html, '</title>')).toBe(1);
  });
});

describe('insertPage', () => {
  it('replaces the tags of index.html and keeps the rest', () => {
    const html = insertPage(INDEX, content({}));
    expect(html).toContain('<title>Rust Servers | Serverscope</title>');
    expect(html).toContain('<meta property="og:title" content="Rust Servers">');
    expect(html).toContain(
      '<meta property="og:url" content="https://serverscope.org/games/252490">',
    );
    expect(html).toContain(
      '<link rel="canonical" href="https://serverscope.org/games/252490">',
    );
    for (const tag of [
      '<title>',
      'name="description"',
      '"og:title"',
      '"og:description"',
      '"og:url"',
    ]) {
      expect(times(html, tag)).toBe(1);
    }
    expect(html).not.toContain('Home description');
    expect(html).toContain('/assets/index-abc.js');
    expect(html).toContain('og:image');
    expect(html).not.toContain('noindex');
    expect(html).toMatch(/text<\/div>\s*<div id="root"><\/div>/);
  });

  it('keeps the title and the description of index.html for the home page', () => {
    const html = insertPage(INDEX, content({ title: null, description: null }));
    expect(html).toContain(
      '<title>Serverscope: Steam Game Server Stats and Rankings</title>',
    );
    expect(times(html, 'content="Home description"')).toBe(2);
    expect(html).toContain('rel="canonical"');
  });

  it('adds noindex, and nothing else to a page that does not exist', () => {
    const html = insertPage(
      INDEX,
      content({ description: null, canonical: null, noindex: true, text: '' }),
    );
    expect(html).toContain('<meta name="robots" content="noindex">');
    expect(html).not.toContain('canonical');
    expect(html).toContain('name="description" content="Home description"');
    expect(html).toContain('<body>\n  <div id="root"></div>\n</body>');
  });

  it('refuses an answer that is not index.html', () => {
    expect(() => insertPage('<html>Bad gateway</html>', content({}))).toThrow();
  });
});

describe('texts', () => {
  it('shows the facts of a server', () => {
    const text = serverText(server);
    for (const fact of [
      '<dt>Players</dt><dd>1,531/1,600</dd>',
      '<dt>Rank</dt><dd>#2</dd>',
      '<dt>Average, 7 days</dt><dd>1,518.6</dd>',
      '<dt>Record</dt><dd>2,999 on 2026-12-03</dd>',
      '<dt>Address</dt><dd>192.0.2.1:28015</dd>',
      '<a href="/games/252490">Rust</a>',
    ]) {
      expect(text).toContain(fact);
    }
  });

  it('leaves out what is not known, and keeps 0', () => {
    const text = serverText({
      ...server,
      name: '  ',
      rank: 0,
      players: 0,
      map: '',
      average7d: null,
      record: null,
    });
    expect(text).toContain('<h1>192.0.2.1:28015</h1>');
    expect(text).toContain('<dd>0/1,600</dd>');
    expect(text).toContain('<dt>Rank</dt><dd>—</dd>');
    for (const label of ['Map', 'Average', 'Record']) {
      expect(text).not.toContain(`<dt>${label}`);
    }
    expect(serverText({ ...server, average7d: 0 })).toContain(
      '<dt>Average, 7 days</dt><dd>0</dd>',
    );
  });

  it('adds up the games, and has no list without them', () => {
    const rust = { appid: 1, name: 'Rust', servers: 3000, players: 59000 };
    const dayz = { appid: 2, name: 'DayZ', servers: 94, players: 570 };
    const text = homeText([rust, dayz]);
    expect(text).toContain('<li>3,094 Servers</li><li>59,570 Players</li>');
    expect(text).toContain('<a href="/games/2">DayZ</a>');
    expect(homeText([])).not.toContain('Popular Games');
    expect(gameText(dayz, [])).not.toContain('Top servers');
  });

  it('writes the sitemap', () => {
    expect(sitemapXml(['https://serverscope.org/?a&b'])).toContain(
      '<url><loc>https://serverscope.org/?a&amp;b</loc></url>',
    );
  });
});
