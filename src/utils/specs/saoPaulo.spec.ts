import { execFileSync } from 'child_process';
import { readFileSync } from 'fs';
import { join } from 'path';
import ts from 'typescript';

import { spDaysBetween, spParts, spToUtc } from '../saoPaulo';

// 23:30 of 31/12/2026 in São Paulo, already 2027 in UTC.
const NEW_YEAR_EVE = '2027-01-01T02:30:00Z';
const PARTS = { year: 2026, month: 12, day: 31, hour: 23, minute: 30, weekday: 4 };
const NINE_AM = { year: 2027, month: 1, day: 2, hour: 9, minute: 0 };

describe('spParts', () => {
  it('reads the São Paulo clock, from a date string or from milliseconds', () => {
    expect(spParts(NEW_YEAR_EVE)).toEqual(PARTS);
    expect(spParts(Date.parse(NEW_YEAR_EVE))).toEqual(PARTS);
  });

  it('calls midnight hour 0 of the new day', () => {
    expect(spParts('2027-01-01T03:00:00Z')).toEqual({
      year: 2027,
      month: 1,
      day: 1,
      hour: 0,
      minute: 0,
      weekday: 5,
    });
  });

  it.each(['', 'lixo', null, undefined, NaN])('has no date to give for %j', at => {
    expect(Object.values(spParts(at as string))).toEqual(Array(6).fill(NaN));
    expect(spDaysBetween(at as string, NEW_YEAR_EVE)).toBeNaN();
  });
});

describe('spToUtc', () => {
  it('gives the instant of a São Paulo time', () => {
    expect(spToUtc(NINE_AM).toISOString()).toBe('2027-01-02T12:00:00.000Z');
  });

  it('rolls over days past the end of the month', () => {
    expect(spToUtc({ ...NINE_AM, day: 34, hour: 23 }).toISOString()).toBe(
      '2027-02-04T02:00:00.000Z',
    );
  });
});

describe('spToUtc read back by spParts', () => {
  it.each([
    ['midnight', { year: 2027, month: 1, day: 2, hour: 0, minute: 0, weekday: 6 }],
    ['the last minute of a year', { ...PARTS, minute: 59 }],
    ['a winter morning', { year: 2027, month: 7, day: 5, hour: 9, minute: 30, weekday: 1 }],
    // Zone tables still have DST here, as an old phone has for every summer.
    ['a summer with DST', { year: 2018, month: 1, day: 15, hour: 9, minute: 0, weekday: 1 }],
  ])('%s', (_, parts) => {
    expect(spParts(spToUtc(parts).getTime())).toEqual(parts);
  });
});

describe('spDaysBetween', () => {
  it.each([
    ['2027-01-01T03:00:00Z', 1],
    ['2027-01-01T02:59:00Z', 0],
    ['2026-12-31T03:00:00Z', 0],
    ['2026-12-31T02:59:00Z', -1],
    ['2027-02-01T02:30:00Z', 31],
  ])('%s is %i calendar days from the evening of 31/12', (at, days) => {
    expect(spDaysBetween(at, NEW_YEAR_EVE)).toBe(days);
  });
});

// Jest cannot change the zone of its own process, so the module runs in another one.
describe.each([
  ['Asia/Tokyo', -540],
  ['America/Los_Angeles', 480],
])('on a device in %s', (zone, offset) => {
  it('still answers in São Paulo time', () => {
    const { outputText } = ts.transpileModule(
      readFileSync(join(__dirname, '../saoPaulo.ts'), 'utf8'),
      { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } },
    );
    const script = `${outputText}
      console.log(JSON.stringify([
        new Date('${NEW_YEAR_EVE}').getTimezoneOffset(),
        exports.spParts('${NEW_YEAR_EVE}'),
        exports.spToUtc(${JSON.stringify(NINE_AM)}),
        exports.spDaysBetween('2027-01-01T03:00:00Z', '${NEW_YEAR_EVE}'),
        exports.spParts(exports.spToUtc(${JSON.stringify(NINE_AM)}).getTime()),
      ]));`;
    const output = execFileSync(process.execPath, ['-e', script], {
      env: { ...process.env, TZ: zone },
      encoding: 'utf8',
    });
    expect(JSON.parse(output)).toEqual([
      offset,
      PARTS,
      '2027-01-02T12:00:00.000Z',
      1,
      { ...NINE_AM, weekday: 6 },
    ]);
  });
});
