import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import { ParseIdPipe } from '../common/parse-id.pipe';
import { secondsToNextRefresh } from '../common/redis-cache.interceptor';
import { REDIS_CLIENT } from '../developers/guards/rate-limit.guard';
import { GamesService } from '../games/games.service';
import { ServersService } from '../servers/servers.service';
import { siteOrigin } from '../users/mail.service';
import {
  GameRow,
  gamesPageText,
  gameText,
  homeText,
  insertPage,
  PageContent,
  serverName,
  serverText,
  sitemapXml,
} from './page-html';
import { SearchThresholdService } from './search-threshold.service';

const INDEX_TIMEOUT_MS = 2000;
const TOP_SERVERS = 15; // the first page of the list on the website
const MAX_GAMES = 100;

export interface Page {
  status: 200 | 404;
  html: string;
}

// Titles and descriptions are the same as in the website, which sets them again when it opens another page
@Injectable()
export class PagesService {
  private readonly logger = new Logger(PagesService.name);
  private readonly parseId = new ParseIdPipe();
  private readonly site: string;
  private readonly indexUrl: string;
  private readonly cacheEnabled: boolean;

  constructor(
    private readonly gamesService: GamesService,
    private readonly serversService: ServersService,
    private readonly threshold: SearchThresholdService,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    config: ConfigService,
  ) {
    this.site = siteOrigin(config);
    this.indexUrl = new URL(
      '/index.html',
      config.get<string>('SITE_INTERNAL_URL') || this.site,
    ).href;
    this.cacheEnabled = config.get<string>('CACHE_ENABLED') !== 'false';
  }

  home(): Promise<Page> {
    return this.page('/', async () => ({
      title: null,
      description: null,
      text: homeText(await this.findGames()),
    }));
  }

  games(): Promise<Page> {
    return this.page('/games', async () => ({
      title: 'Steam Games by Servers and Players',
      description:
        "Servers and players online in 16 Steam games: Rust, DayZ, Counter-Strike 2, Garry's Mod and more. Updated every 15 minutes.",
      text: gamesPageText(await this.findGames()),
    }));
  }

  game(id: string): Promise<Page> {
    return this.pageOf('Game', id, (appid) =>
      this.page(`/games/${appid}`, async () => {
        const game = await this.gamesService.findByAppid(appid);
        const { data } = await this.serversService.findAll({
          appid,
          limit: TOP_SERVERS,
        });
        return {
          title: `${game.name} Servers: Ranking, Player Count, Forecast`,
          description: `${game.name} servers ranked by player activity: players online, history, maps and regions. Updated every 15 minutes.`,
          text: gameText(game, data),
        };
      }),
    );
  }

  server(id: string): Promise<Page> {
    return this.pageOf('Server', id, (serverId) =>
      this.page(`/servers/${serverId}`, async () => {
        const server = await this.serversService.findOne(serverId);
        const [games, { passport }, noindex] = await Promise.all([
          this.findGames(),
          this.serversService.findInsights(serverId),
          this.threshold.isBelow(server),
        ]);
        const game = games.find(({ appid }) => appid === server.appid);
        // a failure, not a page that does not exist
        if (!game) throw new Error(`No game ${server.appid}`);
        const name = serverName(server);
        const article = /^[aeiou]/i.test(game.name) ? 'an' : 'a';
        return {
          title: `${name}: ${game.name} Server Player History`,
          description: `Player history, rank and uptime of ${name}, ${article} ${game.name} server. Updated every 15 minutes.`,
          noindex,
          text: serverText({
            ...server,
            game,
            notCounted: server.notCounted !== null,
            average7d: passport.average7d,
            record: passport.record,
          }),
        };
      }),
    );
  }

  sitemap(): Promise<string> {
    return this.cached('/sitemap.xml', async () => {
      const games = await this.findGames();
      const servers: number[] = [];
      for (const { appid } of games) {
        servers.push(...(await this.threshold.findTop(appid)));
      }
      return sitemapXml(
        [
          '/',
          '/games',
          '/charts',
          ...games.map(({ appid }) => `/games/${appid}`),
          ...servers.map((id) => `/servers/${id}`),
        ].map((path) => this.site + path),
      );
    });
  }

  // As on the website, the most played first
  private async findGames(): Promise<GameRow[]> {
    const { data } = await this.gamesService.findAll({ limit: MAX_GAMES });
    return data;
  }

  private async page(
    path: string,
    build: () => Promise<
      Pick<PageContent, 'title' | 'description' | 'text'> & {
        noindex?: boolean;
      }
    >,
  ): Promise<Page> {
    const content = await this.cached<PageContent>(path, async () => ({
      noindex: false,
      canonical: this.site + path,
      ...(await build()),
    }));
    return { status: 200, html: await this.render(content) };
  }

  // What the API answers with 400 or 404 is a page that does not exist. Any other error goes on: the website
  // then opens without the text
  private async pageOf(
    kind: 'Game' | 'Server',
    id: string,
    open: (id: number) => Promise<Page>,
  ): Promise<Page> {
    try {
      return await open(this.parseId.transform(id));
    } catch (error) {
      if (
        !(error instanceof NotFoundException) &&
        !(error instanceof BadRequestException)
      ) {
        throw error;
      }
      const html = await this.render({
        title: `${kind} not found`,
        description: null,
        canonical: null,
        noindex: true,
        text: '',
      });
      return { status: 404, html };
    }
  }

  // index.html is asked for every time: after a release of the website an older one names files that are gone
  private async render(content: PageContent): Promise<string> {
    try {
      const response = await fetch(this.indexUrl, {
        signal: AbortSignal.timeout(INDEX_TIMEOUT_MS),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return insertPage(await response.text(), content);
    } catch (error) {
      this.logger.warn(`${this.indexUrl}: ${String(error)}`);
      throw new ServiceUnavailableException('The page is not available');
    }
  }

  // By the path without the query, so that ?anything does not go around the cache
  private async cached<T>(path: string, build: () => Promise<T>): Promise<T> {
    const key = `cache:page:${path}`;
    if (this.cacheEnabled) {
      try {
        const found = await this.redis.get(key);
        if (found !== null) return JSON.parse(found) as T;
      } catch {
        // Without Redis the page is built from the database
      }
    }
    const value = await build();
    if (this.cacheEnabled) {
      this.redis
        .set(key, JSON.stringify(value), 'EX', secondsToNextRefresh(Date.now()))
        .catch(() => undefined);
    }
    return value;
  }
}
