import { countryOf } from './country';

export const REGIONS = ['NA', 'SA', 'EU', 'AS', 'OC', 'AF'] as const;
export type Region = (typeof REGIONS)[number];

// Continents of countries by GeoNames (geonames.org, CC BY 4.0): Russia is in Europe, Turkey in Asia,
// Central America and the Caribbean in North America
const COUNTRIES: Record<Region, string> = {
  NA:
    'AG AI AN AW BB BL BM BQ BS BZ CA CR CU CW DM DO GD GL GP GT HN HT JM ' +
    'KN KY LC MF MQ MS MX NI PA PM PR SV SX TC TT US VC VG VI',
  SA: 'AR BO BR CL CO EC FK GF GY PE PY SR UY VE',
  EU:
    'AD AL AT AX BA BE BG BY CH CS CY CZ DE DK EE ES FI FO FR GB GG GI GR ' +
    'HR HU IE IM IS IT JE LI LT LU LV MC MD ME MK MT NL NO PL PT RO RS RU ' +
    'SE SI SJ SK SM UA VA XK',
  AS:
    'AE AF AM AZ BD BH BN BT CC CN GE HK ID IL IN IO IQ IR JO JP KG KH KP ' +
    'KR KW KZ LA LB LK MM MN MO MV MY NP OM PH PK PS QA SA SG SY TH TJ TM ' +
    'TR TW UZ VN YE',
  OC:
    'AS AU CK CX FJ FM GU KI MH MP NC NF NR NU NZ PF PG PN PW SB TK TL TO ' +
    'TV UM VU WF WS',
  AF:
    'AO BF BI BJ BW CD CF CG CI CM CV DJ DZ EG EH ER ET GA GH GM GN GQ GW ' +
    'KE KM LR LS LY MA MG ML MR MU MW MZ NA NE NG RE RW SC SD SH SL SN SO ' +
    'SS ST SZ TD TG TN TZ UG YT ZA ZM ZW',
};

const regionByCountry = new Map<string, Region>(
  REGIONS.flatMap((region) =>
    COUNTRIES[region]
      .split(' ')
      .map((country): [string, Region] => [country, region]),
  ),
);

/** Continent of the country of the address, or null if it has none (Steam relay addresses 169.254.x.x) */
export function regionOf(ip: string): Region | null {
  const country = countryOf(ip);
  return country === null ? null : (regionByCountry.get(country) ?? null);
}
