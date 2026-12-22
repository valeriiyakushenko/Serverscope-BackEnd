import { isIPv6 } from 'net';

// The address a per-IP limit counts by. One IPv6 connection usually gets a whole /64,
// so all its addresses share one bucket; an IPv4 address inside IPv6 is that IPv4 address.
export function ipBucket(ip: string): string {
  if (!isIPv6(ip)) return ip;

  // the URL parser leaves one spelling: lower case, no leading zeros, "::", no dotted IPv4
  const [address] = ip.split('%');
  const { hostname } = new URL(`http://[${address}]`);
  const [head, tail] = hostname
    .slice(1, -1)
    .split('::')
    .map((part) => (part ? part.split(':') : []));
  const groups = tail
    ? [...head, ...Array<string>(8 - head.length - tail.length).fill('0')]
    : head;
  if (tail) groups.push(...tail);

  if (groups.slice(0, 6).join(':') === '0:0:0:0:0:ffff') {
    return groups
      .slice(6)
      .map((group) => parseInt(group, 16))
      .flatMap((pair) => [pair >> 8, pair & 255])
      .join('.');
  }
  return `${groups.slice(0, 4).join(':')}::/64`;
}
