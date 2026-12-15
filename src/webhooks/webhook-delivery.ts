import { createHmac } from 'crypto';
import { lookup } from 'dns/promises';
import { request } from 'https';
import { BlockList } from 'net';

const TIMEOUT_MS = 5_000;

// The API runs inside a home network: a webhook must never reach it.
// Everything that is not public IPv4 space (IANA special-purpose registry).
const NOT_PUBLIC = new BlockList();
for (const [net, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const) {
  NOT_PUBLIC.addSubnet(net, prefix);
}

// IPv4 only: home devices can have public IPv6 addresses that no list would catch
export async function resolvePublicAddress(hostname: string): Promise<string> {
  const addresses = await lookup(hostname, { family: 4, all: true });
  if (addresses.some(({ address }) => NOT_PUBLIC.check(address))) {
    throw new Error(`${hostname} is not a public address`);
  }
  return addresses[0].address;
}

export function sign(secret: string, timestamp: number, body: string): string {
  const hmac = createHmac('sha256', secret).update(`${timestamp}.${body}`);
  return `t=${timestamp},v1=${hmac.digest('hex')}`;
}

// Returns the HTTP status. Redirects are not followed and the answer's body is not read.
export async function postWebhook(
  url: string,
  secret: string,
  deliveryId: string,
  body: string,
): Promise<number> {
  const address = await resolvePublicAddress(new URL(url).hostname);

  return new Promise((resolve, reject) => {
    const req = request(
      url,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(body),
          'User-Agent': 'Serverscope-Webhooks',
          'X-Serverscope-Delivery': deliveryId,
          'X-Serverscope-Signature': sign(
            secret,
            Math.floor(Date.now() / 1000),
            body,
          ),
        },
        // connect to the address checked above: a second DNS lookup could return another one
        family: 4,
        lookup: (_hostname, _options, callback) => callback(null, address, 4),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      },
      (res) => {
        resolve(res.statusCode ?? 0);
        res.destroy();
      },
    );
    req.on('error', reject);
    req.end(body);
  });
}
