// Visits, reminders and deadlines run on the São Paulo clock, whatever the device zone.

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
// Fixed UTC-3, and not Intl: a phone with an old zone table still has the DST abolished in 2019.
const OFFSET_MS = 3 * HOUR_MS;

export interface SpDateTime {
  year: number;
  /** 1 to 12. */
  month: number;
  day: number;
  hour: number;
  minute: number;
}

export interface SpParts extends SpDateTime {
  /** 0 is Sunday. */
  weekday: number;
}

/** Milliseconds of an instant; NaN when it is missing or unreadable (`new Date(null)` is 1970). */
export const instantOf = (at: string | number | null | undefined): number =>
  at == null ? NaN : new Date(at).getTime();

/** Date and time in São Paulo at an instant (ISO string or milliseconds); all NaN without one. */
export const spParts = (at: string | number): SpParts => {
  const shifted = new Date(instantOf(at) - OFFSET_MS);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
    weekday: shifted.getUTCDay(),
  };
};

/** The instant of a São Paulo date and time. */
export const spToUtc = ({ year, month, day, hour, minute }: SpDateTime): Date =>
  new Date(Date.UTC(year, month - 1, day, hour, minute) + OFFSET_MS);

const dayNumber = (at: string | number): number => Math.floor((instantOf(at) - OFFSET_MS) / DAY_MS);

/** Calendar days in São Paulo from `now` to `at`; negative when `at` is on an earlier day. */
export const spDaysBetween = (at: string | number, now: string | number): number =>
  dayNumber(at) - dayNumber(now);
