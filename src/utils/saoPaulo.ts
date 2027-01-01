// Visits, reminders and deadlines run on the São Paulo clock, whatever the device zone.

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
/** São Paulo is a fixed UTC-3 (no DST). */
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

const createFormatter = () => {
  try {
    return new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Sao_Paulo',
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
    });
  } catch {
    // Runtime without the zone.
    return null;
  }
};

const formatter = createFormatter();

const fromZone = (at: number): SpDateTime | null => {
  try {
    const parts = formatter?.formatToParts(at) ?? [];
    const read = (type: string) => Number(parts.find(part => part.type === type)?.value);
    const result = {
      year: read('year'),
      month: read('month'),
      day: read('day'),
      hour: read('hour'),
      minute: read('minute'),
    };
    // The 24-hour clock depends on the device's Intl, so it is not guaranteed.
    const trusted =
      Object.values(result).every(Number.isInteger) &&
      result.hour < 24 &&
      !parts.some(part => part.type === 'dayPeriod');
    return trusted ? result : null;
  } catch {
    return null;
  }
};

const fromOffset = (at: number): SpDateTime => {
  const shifted = new Date(at - OFFSET_MS);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
  };
};

/** Date and time in São Paulo at an instant (ISO string or milliseconds). */
export const spParts = (at: string | number): SpParts => {
  const instant = new Date(at).getTime();
  const parts = fromZone(instant) ?? fromOffset(instant);
  const weekday = new Date(Date.UTC(parts.year, parts.month - 1, parts.day)).getUTCDay();
  return { ...parts, weekday };
};

/** The instant of a São Paulo date and time. */
export const spToUtc = ({ year, month, day, hour, minute }: SpDateTime): Date =>
  new Date(Date.UTC(year, month - 1, day, hour, minute) + OFFSET_MS);

const dayNumber = (at: string | number): number => {
  const { year, month, day } = spParts(at);
  return Date.UTC(year, month - 1, day) / DAY_MS;
};

/** Calendar days in São Paulo from `now` to `at`; negative when `at` is on an earlier day. */
export const spDaysBetween = (at: string | number, now: string | number): number =>
  dayNumber(at) - dayNumber(now);
