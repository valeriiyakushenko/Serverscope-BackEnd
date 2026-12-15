import { postWebhook, resolvePublicAddress, sign } from './webhook-delivery';

describe('sign', () => {
  it('is HMAC-SHA256 of "<timestamp>.<body>" in hex', () => {
    // openssl: printf '1700000000.{"id":"1"}' | openssl dgst -sha256 -hmac whsec_test
    expect(sign('whsec_test', 1700000000, '{"id":"1"}')).toBe(
      't=1700000000,v1=11bf4466ea17c3df3fd743af0b435368e16b7a05eb8eced85e8c4670767bdec5',
    );
  });
});

describe('resolvePublicAddress', () => {
  it.each([
    'localhost',
    '127.0.0.1',
    '0.0.0.0',
    '10.1.2.3',
    '100.64.0.1',
    '169.254.169.254',
    '172.31.255.255',
    '192.168.0.60',
    '224.0.0.1',
    '255.255.255.255',
    // other spellings of private addresses, as URL normalizes them
    new URL('https://2130706433/').hostname,
    new URL('https://0xc0a8003c/').hostname,
    new URL('https://[::1]/').hostname,
    new URL('https://[::ffff:192.168.0.60]/').hostname,
  ])('refuses %s', async (host) => {
    await expect(resolvePublicAddress(host)).rejects.toThrow();
  });

  it.each(['8.8.8.8', '172.32.0.1', '100.128.0.1'])(
    'accepts %s',
    async (host) => {
      await expect(resolvePublicAddress(host)).resolves.toBe(host);
    },
  );

  it('is checked again before a delivery', async () => {
    await expect(
      postWebhook('https://192.168.0.60/', 's', '1-1', '{}'),
    ).rejects.toThrow('not a public address');
  });
});
