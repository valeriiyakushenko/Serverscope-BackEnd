import { countryOf } from './country';

describe('countryOf', () => {
  it.each([
    ['1.0.0.0', 'AU'],
    ['1.0.0.255', 'AU'],
    ['1.0.1.0', 'CN'],
    ['8.8.8.8', 'US'],
  ])('finds %s in %s, including the edges of a range', (ip, country) => {
    expect(countryOf(ip)).toBe(country);
  });

  it.each([
    '169.254.10.20',
    '192.168.0.1',
    '0.0.0.0',
    '255.255.255.255',
    '2001:4860:4860::8888',
    '1.0.0.256',
    '',
  ])('has no country for "%s"', (ip) => {
    expect(countryOf(ip)).toBeNull();
  });
});
