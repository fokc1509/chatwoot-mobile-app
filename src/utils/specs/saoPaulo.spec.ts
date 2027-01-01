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

  describe('when the runtime cannot be trusted with the zone', () => {
    afterEach(() => jest.restoreAllMocks());

    const partsWith = (formatter: () => unknown) => {
      jest
        .spyOn(Intl, 'DateTimeFormat')
        .mockImplementation(formatter as unknown as typeof Intl.DateTimeFormat);
      let parts;
      jest.isolateModules(() => {
        parts = jest
          .requireActual<typeof import('../saoPaulo')>('../saoPaulo')
          .spParts(NEW_YEAR_EVE);
      });
      return parts;
    };
    const answering = (answer: Record<string, string>) => () => ({
      formatToParts: () => Object.entries(answer).map(([type, value]) => ({ type, value })),
    });
    const DAY = { year: '2026', month: '12', day: '31', minute: '30' };

    it.each([
      [
        'the zone is missing',
        () => {
          throw new RangeError('Invalid time zone');
        },
      ],
      ['formatToParts is missing', () => ({})],
      ['a part is missing', answering(DAY)],
      ['the 24-hour clock is ignored', answering({ ...DAY, hour: '11', dayPeriod: 'PM' })],
      ['midnight comes as 24', answering({ ...DAY, hour: '24' })],
    ])('%s: falls back to UTC-3', (_, formatter) => {
      expect(partsWith(formatter)).toEqual(PARTS);
    });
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
      ]));`;
    const output = execFileSync(process.execPath, ['-e', script], {
      env: { ...process.env, TZ: zone },
      encoding: 'utf8',
    });
    expect(JSON.parse(output)).toEqual([offset, PARTS, '2027-01-02T12:00:00.000Z', 1]);
  });
});
