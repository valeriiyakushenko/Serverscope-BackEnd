// Load test of the site's API routes with k6.
// Run from a machine in the server's LAN, straight at the backend (not through Cloudflare):
//   k6 run -e SCENARIO=server -e LABEL=cache-on load/k6.js
// or with Docker:
//   docker run --rm --network host -v "$PWD/load:/load" -e OUT_DIR=/load/out \
//     -e SCENARIO=server -e LABEL=cache-on grafana/k6 run /load/k6.js
// The summary goes to $OUT_DIR/<LABEL>-<SCENARIO>.json (default: ./out).
// SCENARIO: list | server | mixed. The machine's address must be in RATE_LIMIT_EXEMPT_IPS,
// otherwise the per-IP limit answers 429 and the test measures the limit, not the API.
import http from 'k6/http';
import exec from 'k6/execution';
import { Rate } from 'k6/metrics';

const BASE = __ENV.BASE_URL || 'http://192.168.0.60:3000';
const SCENARIO = __ENV.SCENARIO || 'mixed';
const LABEL = __ENV.LABEL || 'run';
const OUT_DIR = __ENV.OUT_DIR || 'out';
// page views per second at each step
const RATES = (__ENV.RATES || '2,5,10,20,40').split(',').map(Number);
const RAMP_S = Number(__ENV.RAMP_S || 15);
const HOLD_S = Number(__ENV.HOLD_S || 60);
const SERVERS_PER_GAME = 50;

const cacheHit = new Rate('cache_hit');

const stages = [];
for (const rate of RATES) {
  stages.push({ target: rate, duration: `${RAMP_S}s` });
  stages.push({ target: rate, duration: `${HOLD_S}s` });
}

const thresholds = {
  // stop the run when the live system starts failing
  http_req_failed: [{ threshold: 'rate<0.05', abortOnFail: true, delayAbortEval: '10s' }],
  http_req_duration: [{ threshold: 'p(95)<3000', abortOnFail: true, delayAbortEval: '10s' }],
};
// per-step submetrics, so the summary has p50/p95/p99 for every step
RATES.forEach((_, i) => {
  thresholds[`http_req_duration{step:${i + 1}}`] = ['max>=0'];
  thresholds[`http_req_failed{step:${i + 1}}`] = ['rate>=0'];
  thresholds[`cache_hit{step:${i + 1}}`] = ['rate>=0'];
});

export const options = {
  scenarios: {
    [SCENARIO]: {
      executor: 'ramping-arrival-rate',
      startRate: RATES[0],
      timeUnit: '1s',
      preAllocatedVUs: 50,
      maxVUs: 400,
      stages,
    },
  },
  thresholds,
  summaryTrendStats: ['avg', 'min', 'med', 'p(95)', 'p(99)', 'max', 'count'],
};

export function setup() {
  const games = http.get(`${BASE}/games?page=1&limit=100&sortBy=players&order=desc`).json('data');
  const servers = [];
  for (const game of games) {
    const page = http.get(
      `${BASE}/servers?appid=${game.appid}&page=1&limit=${SERVERS_PER_GAME}&sortBy=rank&sortOrder=asc`,
    );
    for (const s of page.json('data')) servers.push({ id: s.id, appid: s.appid });
  }
  return { appids: games.map((g) => g.appid), servers };
}

function step() {
  const elapsed = exec.instance.currentTestRunDuration / 1000;
  return String(Math.min(RATES.length, Math.floor(elapsed / (RAMP_S + HOLD_S)) + 1));
}

function pick(list) {
  return list[Math.floor(Math.random() * list.length)];
}

function send(requests, page) {
  const tags = { step: step(), page };
  const responses = http.batch(requests.map((url) => ['GET', `${BASE}${url}`, null, { tags }]));
  for (const res of responses) {
    const xc = res.headers['X-Cache'];
    if (xc) cacheHit.add(xc === 'HIT', tags);
  }
}

// what the site requests for one page view
function serverPage(data) {
  const s = pick(data.servers);
  send(
    [
      `/servers/${s.id}`,
      `/games/${s.appid}`,
      `/servers/${s.id}/chart?period=24h`,
      `/servers/${s.id}/rank-chart?period=3d`,
      `/servers/${s.id}/uptime-chart?period=24h`,
    ],
    'server',
  );
}

function listPage(data) {
  const appid = pick(data.appids);
  const page = 1 + Math.floor(Math.random() * 5);
  send(
    [`/games/${appid}`, `/servers?appid=${appid}&page=${page}&limit=100&sortBy=rank&sortOrder=asc`],
    'list',
  );
}

function homePage() {
  send(['/games?page=1&sortBy=players&order=desc'], 'home');
}

export default function (data) {
  if (SCENARIO === 'server') return serverPage(data);
  if (SCENARIO === 'list') return listPage(data);
  const r = Math.random();
  if (r < 0.6) return serverPage(data);
  if (r < 0.9) return listPage(data);
  return homePage();
}

export function handleSummary(summary) {
  return {
    [`${OUT_DIR}/${LABEL}-${SCENARIO}.json`]: JSON.stringify(summary, null, 2),
    stdout: `\n${LABEL}-${SCENARIO}: ${summary.metrics.http_reqs.values.count} requests, failed ${(summary.metrics.http_req_failed.values.rate * 100).toFixed(2)} %\n`,
  };
}
