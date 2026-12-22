import { readFileSync } from 'fs';
import { join } from 'path';
import { gunzipSync } from 'zlib';
import { regionOf } from './region';

describe('regionOf', () => {
  it.each([
    ['8.8.8.8', 'NA'],
    ['77.88.8.8', 'EU'], // Russia
    ['1.0.1.0', 'AS'],
    ['1.0.0.0', 'OC'],
  ])('finds the continent of %s', (ip, region) => {
    expect(regionOf(ip)).toBe(region);
  });

  it('has no region for a Steam relay address', () => {
    expect(regionOf('169.254.10.20')).toBeNull();
  });

  it('knows the continent of every country in the address file', () => {
    const lines = gunzipSync(
      readFileSync(join(__dirname, 'dbip-country-ipv4.csv.gz')),
    )
      .toString()
      .trim()
      .split('\n');
    const firstOf = new Map(
      lines.map((line) => {
        const [first, , code] = line.split(',');
        return [code, first];
      }),
    );
    // not a country, and four territories that GeoNames puts in Antarctica
    for (const code of ['ZZ', 'AQ', 'BV', 'GS', 'HM']) firstOf.delete(code);
    const unknown = [...firstOf].filter(([, ip]) => regionOf(ip) === null);
    expect(unknown).toEqual([]);
  });
});
