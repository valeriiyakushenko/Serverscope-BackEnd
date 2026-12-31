# Serverscope BackEnd

[![deploy](https://github.com/valeriiyakushenko/Serverscope-BackEnd/actions/workflows/deploy.yml/badge.svg?branch=main)](https://github.com/valeriiyakushenko/Serverscope-BackEnd/actions/workflows/deploy.yml)
![NestJS 11](https://img.shields.io/badge/NestJS-11-E0234E?logo=nestjs&logoColor=white)
![TypeScript 5](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-17-4169E1?logo=postgresql&logoColor=white)
![Redis](https://img.shields.io/badge/Redis-cache%20%C2%B7%20limits-FF4438?logo=redis&logoColor=white)
![Swagger](https://img.shields.io/badge/OpenAPI-Swagger-85EA2D?logo=swagger&logoColor=black)
![Docker](https://img.shields.io/badge/Docker-image-2496ED?logo=docker&logoColor=white)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

The REST API of Serverscope. It serves games, servers and their online, rank and uptime charts to the website and, with an API key, to other developers.

**Live: [serverscope.org/api](https://serverscope.org/api/games) · [Swagger](https://serverscope.org/api/v1/docs)**

It is one of the three parts of **Serverscope**: [Worker](https://github.com/valeriiyakushenko/Serverscope-Worker) (data collector) · BackEnd · [FrontEnd](https://github.com/valeriiyakushenko/Serverscope-FrontEnd) (website).

![Swagger UI of the Serverscope API](docs/swagger.png)

## How Serverscope fits together

```mermaid
flowchart LR
    steam["Steam Web API"] -->|every 15 min| worker["Worker<br/>collect · store · rank · forecast"]
    worker -->|writes| db[("PostgreSQL")]
    db -->|reads| api["<b>BackEnd</b><br/>REST API"]
    api <-->|cache · rate limits| redis[("Redis")]
    api -->|HTTP| web["FrontEnd<br/>website"]

    classDef current fill:#257de0,stroke:#1757ac,color:#ffffff
    class api current
```

The Worker is the only part that calls Steam and writes collected data. The BackEnd only reads those tables. It writes only to its own tables: developer accounts, API keys, webhooks and website accounts. The website talks only to the BackEnd.

## What it does

**Two ways in.** The website uses open routes (`/games`, `/servers`) that are limited by IP. Other developers use `/v1` with an `X-API-Key` header and a limit per key. Both read the same data with the same queries. The full API is described in Swagger: at `/api/docs` on a local run, and at [serverscope.org/api/v1/docs](https://serverscope.org/api/v1/docs) on the live site, where the API is served under `/api`.

| Route | What it returns |
|---|---|
| `GET /games`, `/games/:appid` | the 16 games: players and servers now, last 24 hours by hour |
| `GET /servers?appid=…` | servers of a game: search, filters by IP, region, map, game settings, online, VAC, sorting by rank, players or name |
| `GET /servers/maps?appid=…` | maps with at least N servers |
| `GET /servers/filters?appid=…` | regions, maps and game settings to filter by, with the number of servers |
| `GET /servers/:id` | one server with its rank, popularity and stability |
| `GET /servers/:id/chart` | online for 24 h (15-minute steps) or 3, 7, 30 days (hourly) |
| `GET /servers/:id/rank-chart` | daily rank, score and uptime for 3, 7, 30 days |
| `GET /servers/:id/uptime-chart` | share of time with players, by hour or by day |
| `GET /games/:appid/chart` | online history of a game by hour, up to 90 days |
| `GET /servers/:id/forecast`, `/games/:appid/forecast` | expected online by hour: 24 hours for the top 100 servers of a game, 7 days for a game |
| `GET /servers/:id/insights` | website only: usual online by weekday and hour, record, game settings from the server's tags |
| `GET /servers/:id/flags`, `/games/:appid/flags` | anomaly flags of the last 7 checked days with their reasons |
| `GET /games/fast-growing`, `/games/:appid/fast-growing` | servers whose average online has grown fast lately, for all games or for one, recalculated once a day |
| `/v1/servers…`, `/v1/games…` | the same server and game routes, with an API key |
| `GET /v1/games/:appid/maps`, `/regions` | average and peak online by map and by region |
| `POST /v1/auth/register`, `/login` | developer account, JWT for 7 days |
| `POST`, `GET /v1/keys`, `DELETE /v1/keys/:id` | issue, list and revoke API keys |
| `POST`, `GET /v1/webhooks`, `DELETE /v1/webhooks/:id` | subscribe a URL to events, with an API key |
| `POST /auth/register`, `/confirm`, `/resend`, `/login`, `/logout`, `/forgot`, `/reset` | website only: account of a visitor, session cookie for 30 days |
| `POST /auth/:provider/start`, `GET /auth/:provider/callback` | website only: login through `steam`, `google` or `discord` |
| `GET`, `DELETE /me`, `POST /me/password` | website only: the visitor who is logged in |
| `POST /me/email`, `DELETE /me/logins/:provider` | website only: add an email, disconnect Steam, Google or Discord |
| `GET /me/favorites`, `PUT`, `DELETE /me/favorites/:serverId` | website only: favorite servers of the visitor, up to 100 |
| `GET /pages`, `/pages/games`, `/pages/games/:appid`, `/pages/servers/:id` | website only: the page with its title, description and text, as HTML |
| `GET /pages/sitemap.xml` | website only: the pages, the games and up to 100 best servers of each game |
| `GET /health` | state of the database and Redis, no key needed |

**API keys.** A developer registers, logs in and gets a JWT. With it they can issue keys of the form `ss_live_…`. A key is shown once: the database stores only its SHA-256 hash, and passwords are hashed with argon2. A revoked key gets 401 at once.

**Website accounts.** They are separate from developer accounts. A visitor signs up with an email and a password and can log in after opening the link from a letter. The session is an `HttpOnly`, `SameSite=Lax` cookie. The database stores only SHA-256 hashes of session and letter codes. Links work once: 24 hours to confirm an email, 1 hour to set a new password, which also closes other sessions. Login through Steam (OpenID 2.0), Google and Discord (OAuth 2.0 with PKCE) needs no password: an email that the service has confirmed opens the account with the same confirmed email, and their tokens are not stored. A visitor who is logged in can connect and disconnect these logins, and add an email to an account without one; the only way to log in cannot be removed. Sign-up, "send again" and "forgot password" answer the same whether the address has an account or not, and one address gets at most 3 letters per hour. An account whose email is not confirmed is deleted by the first sign-up after 7 days. Requests that change something are accepted only with the `Origin` of the website.

**Rate limiting.** It is a token bucket in Redis. One Lua script reads, refills and spends the bucket atomically, so parallel requests cannot overspend it. Every answer carries `X-RateLimit-Limit`, `X-RateLimit-Remaining` and `X-RateLimit-Reset`. A request over the limit gets `429` with `Retry-After`.

| Bucket | Size | Refill | Applies to |
|---|---|---|---|
| key, `free` | 600 | 20 per second | `/v1/servers…`, `/v1/games…` and `/v1/webhooks` (every new key is `free`) |
| key, `pro` / `enterprise` | 1500 / 3000 | 50 / 100 per second | defined, not issued yet |
| IP, `site` | 300 | 10 per second | website routes, `/health` and `/v1/keys` |
| IP, `auth` | 5 | 5 per minute | register and login of developers, and account routes with a password or a code, against password guessing |
| IP, `letter` | 10 | 1 per hour | `/auth/register`, `/resend`, `/forgot` and `POST /me/email`: they send an email |

All keys of one developer share one bucket, so switching keys does not raise the limit. A developer can have up to 5 active keys; the sixth gets `409` until one is revoked.

Everyone behind one Wi-Fi address shares one `site` bucket, and a server page takes 7 requests. So 300 requests let 42 people open a server page at the same moment, and 10 per second is enough for 30 people who click around the site every 10 seconds each (about 9 requests per second, as part of the pages comes from the browser's memory). Every key tariff is above `site`, so a key is never worse than no key.

**Webhooks.** A key can subscribe up to 5 HTTPS addresses to events of a game or a server: `server.offline`, `server.online` (top-100 servers of each game), `ranking.top_entered` and `anomaly.detected`. Every delivery is signed: `X-Serverscope-Signature: t=<unix seconds>,v1=<hex>`, where `v1` is HMAC-SHA256 of `<t>.<raw body>` with the secret shown when the webhook is created. The Worker writes the events to the database, and the BackEnd picks them up once a minute, so the first attempt comes about 1–2 minutes after the event. Deliveries wait in a Redis queue. Any answer except 2xx within 5 seconds is retried after 1, 5, 30 and 120 minutes. A delivery can arrive twice, so skip a repeated `X-Serverscope-Delivery`. Private and local addresses are refused when the webhook is created and again before every request.

**Response cache in Redis.** GET answers of the game and server routes are cached whole, with the request URL as the key. New data arrives every 15 minutes, and a collection ends about 2 minutes into its slot (at most 147 s on 10 Dec 2026). So every cached answer expires at minute 5 of the next slot (:05, :20, :35, :50), and stale data lives at most about 3 minutes after a collection. Limits are checked before the cache, so a cached answer still needs a valid key. Errors are not cached. The `X-Cache: HIT | MISS` header shows which one you got. A first rough check was made on 10 Dec 2026 from a laptop over a VPN to the server, with 187 ms per round trip. The median for a 7-day online chart went from 1078 ms to 378 ms with the cache, and the cached answer matched the uncached one byte for byte.

**Works without Redis.** If Redis is down, every request is served from the database, without limits and without cache. `CACHE_ENABLED=false` turns the cache off on purpose, for load tests with and without it.

**Pages with text.** Many bots do not run JavaScript and would see an empty page. So the nginx of the website asks `/pages` for the home page, the games and the servers. The API takes the current `index.html` of the website, puts the title, description, canonical address and text of the page into it, and answers 404 for a game or a server that does not exist. On 429, 5xx or no answer, nginx opens the plain `index.html`. Names of servers are chosen by strangers, so everything is escaped. A server gets `noindex` if it had players on fewer than 13 of the last 14 collected days, had fewer than 3 on average, or shows signs of invented players. When there is not enough data to tell, the page has no `noindex`.

**Health check.** `GET /health` returns `{ status, database, redis }`. `ok` means both are up. `degraded` means Redis is down and the API works without cache and limits. If the database does not answer within 2 seconds, the status is `error` and the code is `503`.

**Calls from a browser.** Any website can call `/v1` from its own pages: CORS is open there, because access is by key or token and never by cookies. A key used in a public page is visible to its visitors. The open website routes have no CORS.

**Forecasts.** The Worker stores the forecasts of several models, and the API picks one for each hour by their measured errors. For a game it is Holt–Winters with a weekly season for the first 48 hours, then "same hour last week". For a server it is Holt–Winters with a daily season, for 24 hours only: after the first day it is no better than "same as yesterday". Every point names its model.

**Honest charts.** Online charts are read from the Worker's tiered tables: 15-minute points for 24 hours, hourly sums for longer periods. They include only finished intervals. If the game was collected and the server was not in the list, it counts as 0 players, because the Worker stores only servers that have players. If there was no collection, or no rating calculation that day, the value is `null`, not 0, so a gap in the data does not look like a dead server.

**Servers that are not counted.** Some addresses list servers with invented players. The Worker marks them for a week and leaves them out of the totals, charts and ratings. The API shows such servers only in a search by name or IP, after all others and with `rank` 0. A server page gives the reason, and a game gives the number of servers and players left out. An API that runs with an older Worker finds no marks and leaves nothing out. For Counter-Strike 2 and Counter-Strike: Source, the history starts on 18 November 2026, and the maps start at the first hour collected without these addresses.

**Server countries.** `country` is found by the server's IP address in a file that is loaded into memory on start, so there is no outside request. It is `null` for Steam relay addresses (`169.254.x.x`), which hide the real one. The `region` filter is the continent of that country. The `region` field of a server is different: it is the code the server itself reports to Steam.

**Predictable errors.** Every error has the same shape, `{ type, title, status, detail, instance }`, in the style of RFC 9457 problem details. Ids in the path must be integers from 1 to 2³¹−1, and anything else is a 400 instead of a database error. Text filters take up to 128 characters without null bytes. An unexpected failure is a 500 in the same shape: its cause goes to the log, not to the client. In search, `%`, `_` and `\` are matched literally.

## Quick start

You need Node.js 24 (the version in the Docker image) and a PostgreSQL database filled by the [Worker](https://github.com/valeriiyakushenko/Serverscope-Worker). Redis is optional.

```bash
git clone https://github.com/valeriiyakushenko/Serverscope-BackEnd.git
cd Serverscope-BackEnd
npm ci
cp .env.example .env          # database, Redis, JWT_SECRET
npm run migration:run         # creates the tables of this service
npm run start:dev             # http://localhost:3000, Swagger at /api/docs
```

| Script | What it does |
|---|---|
| `npm run start:dev` | start with watch mode |
| `npm run build`, `npm run start:prod` | build to `dist/` and run it |
| `npm test` | tests of the rate limiter, the cache, the webhooks, the accounts, CORS, errors and the health check (Jest) |
| `npm run lint` | ESLint with Prettier |
| `npm run migration:run` | apply this service's migrations |

A local run never migrates the database on its own. Migrations run on start only with `NODE_ENV=production`, which is set in the Docker image.

<details>
<summary><b>Environment variables</b></summary>

| Variable | Required | Default | Purpose |
|---|---|---|---|
| `DB_HOST`, `DB_PORT` | no | `localhost`, `5432` | PostgreSQL |
| `DB_USERNAME`, `DB_PASSWORD`, `DB_NAME` | yes | — | database credentials |
| `PORT` | no | `3000` | HTTP port |
| `REDIS_HOST`, `REDIS_PORT` | no | `127.0.0.1`, `6379` | Redis for limits and cache |
| `REDIS_PASSWORD` | no | — | Redis password |
| `CACHE_ENABLED` | no | `true` | `false` turns the response cache off |
| `RATE_LIMIT_EXEMPT_IPS` | no | — | addresses without IP limits, for load tests |
| `JWT_SECRET` | yes | — | signs developer tokens; the app does not start without it |
| `SITE_URL` | for accounts | `http://localhost:5173` | the website's address: links in letters and the allowed `Origin` |
| `SITE_INTERNAL_URL` | no | `SITE_URL` | where `/pages` takes the `index.html` of the website, e.g. its address in the local network |
| `RESEND_API_KEY`, `MAIL_FROM` | for accounts | — | letters through [Resend](https://resend.com). Without them a local run prints letters to the console, and production answers `503` to sign-up |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET` | no | — | login through Google and Discord. Without its keys the service answers `503`; Steam needs none |

</details>

<details>
<summary><b>Docker and deployment</b></summary>

The image is built in two stages. The first runs `npm test` and `npm run build`, so a failing test means no image. The final image has only production dependencies and `dist/`, and runs as the `node` user on port 3000.

```bash
docker build -t serverscope-backend .
docker run -d --env-file .env -p 3000:3000 serverscope-backend
```

Development happens in `dev`. A push to `main` is a deploy: [GitHub Actions](.github/workflows/deploy.yml) builds the image and publishes it to GitHub Container Registry, and Watchtower installs it on the server.

</details>

<details>
<summary><b>Response shapes</b></summary>

- Game: `id, appid, name, image_link, players, servers, hourly_online[24], updated_at`
- Server: `id, ip, queryPort, gamePort, name, appid, map, isSecure, isDedicated, os, region, country, maxPlayers, players, rank, hourlyOnline[24], isOnline, version, lastSeenAt, updatedAt, popularity, stability`
- What is not counted: a single game has `notCounted: { servers, players, atLeast } | null`, a server in a list has `notCounted: boolean`, and a single server has `notCounted: { reason, since, lastSeenAt, until } | null`.
- Lists: `{ data, total, page, limit }` (servers also return `totalPages`). Up to 100 items per page.
- Fast growing servers: `{ calculatedAt, data: [{ place, id, name, ip, gamePort, averagePlayers, previousAveragePlayers }] }`. `data` is empty if no server of the game grows fast that day. `previousAveragePlayers` is 0 for a new server. For all games: `{ calculatedAt, games: [{ appid, name, data }] }`, only games whose `data` is not empty.
- Charts: `{ points: [...] }` with `time` and the values of each point.

</details>

## Project structure

```
src/
  main.ts           bootstrap: URI versioning, validation, error filter, Swagger
  app.module.ts     config, TypeORM, modules
  games/            /games and /v1/games: list, history, maps, regions, fast growing servers
  series/           forecasts and anomaly flags of games and servers
  servers/          /servers and /v1/servers: lists, filters, charts, insights
  developers/       /v1/auth and /v1/keys, API key, JWT and rate-limit guards
  farms/            addresses that are not counted and the reasons
  geo/              country and continent of an IP address
  health/           /health
  users/            /auth and /me: website accounts, sessions, letters, login through other services, favorite servers
  webhooks/         /v1/webhooks, delivery queue, signature
  common/           Redis cache, error filter, id validation
  migrations/       tables of developers, API keys, webhooks and website accounts
```

## License

[MIT](LICENSE)

`src/geo/dbip-country-ipv4.csv.gz` holds the IPv4 rows of IP to Country Lite (December 2026): [IP Geolocation by DB-IP](https://db-ip.com), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). DB-IP publishes a new file every month. To update it:

```bash
curl -f https://download.db-ip.com/free/dbip-country-lite-YYYY-MM.csv.gz | gunzip | grep -v : | gzip -9n > src/geo/dbip-country-ipv4.csv.gz
```
