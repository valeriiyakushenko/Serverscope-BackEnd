import { readFileSync } from 'fs';
import { isIPv4 } from 'net';
import { join } from 'path';
import { gunzipSync } from 'zlib';

const toNumber = (ip: string): number =>
  ip.split('.').reduce((sum, part) => sum * 256 + Number(part), 0);

// DB-IP IP to Country Lite, IPv4 rows only: "first,last,code", sorted and without gaps, so the first address is enough.
// ZZ = not a public address. How to update the file: README, "Server countries"
const starts: number[] = [];
const codes: string[] = [];
for (const line of gunzipSync(
  readFileSync(join(__dirname, 'dbip-country-ipv4.csv.gz')),
)
  .toString()
  .trim()
  .split('\n')) {
  const [first, , code] = line.split(',');
  starts.push(toNumber(first));
  codes.push(code);
}

/** ISO 3166-1 alpha-2 code, or null if the address has no country (Steam relay addresses 169.254.x.x) */
export function countryOf(ip: string): string | null {
  if (!isIPv4(ip)) return null;
  const address = toNumber(ip);
  let low = 0;
  let high = starts.length;
  // the last range that starts at or before the address
  while (high - low > 1) {
    const middle = (low + high) >> 1;
    if (starts[middle] <= address) low = middle;
    else high = middle;
  }
  return codes[low] === 'ZZ' ? null : codes[low];
}
