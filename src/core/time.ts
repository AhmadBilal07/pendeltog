/**
 * Time for the whole app. An instant is epoch milliseconds (UTC) and a duration is milliseconds;
 * every comparison is on exact instants and only the display rounds. All user-facing time is
 * Europe/Oslo (daylight saving included), independent of the device's own time zone.
 */

export type Instant = number;
export type Duration = number;

export const SECOND: Duration = 1000;
export const MINUTE: Duration = 60 * SECOND;
export const HOUR: Duration = 60 * MINUTE;

export const minutes = (n: number): Duration => n * MINUTE;
export const seconds = (n: number): Duration => n * SECOND;

/** Single source of "now", so every engine can be tested with a fake clock. */
export type Clock = () => Instant;
export const systemClock: Clock = () => Date.now();

/** A calendar date as "YYYY-MM-DD". */
export type LocalDate = string;

const ZONE = 'Europe/Oslo';

/** Wall-clock fields of an instant in Oslo. */
export interface OsloTime {
  year: number;
  /** 1..12 */
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  millisecond: number;
}

const formatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: ZONE,
  hourCycle: 'h23',
  year: 'numeric', month: 'numeric', day: 'numeric',
  hour: 'numeric', minute: 'numeric', second: 'numeric',
});

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** Turns -0 into 0, so rounding results compare and print cleanly. */
const noNegativeZero = (n: number) => (n === 0 ? 0 : n);
const floorMod = (a: number, n: number) => ((a % n) + n) % n;
const pad2 = (n: number) => String(n).padStart(2, '0');

let cacheKey = NaN;
let cacheValue: OsloTime | null = null;

export const Oslo = {
  ZONE,

  /** Wall-clock fields in Oslo. */
  at(t: Instant): OsloTime {
    if (t === cacheKey && cacheValue) return cacheValue;
    const parts: Record<string, number> = {};
    for (const p of formatter.formatToParts(new Date(t))) if (p.type !== 'literal') parts[p.type] = Number(p.value);
    const value: OsloTime = {
      year: parts.year!, month: parts.month!, day: parts.day!,
      hour: parts.hour! % 24, minute: parts.minute!, second: parts.second!,
      millisecond: floorMod(t, 1000),
    };
    cacheKey = t;
    cacheValue = value;
    return value;
  },

  /** Offset from UTC in milliseconds at this instant (+1 h in winter, +2 h in summer). */
  offset(t: Instant): Duration {
    const o = Oslo.at(t);
    return Date.UTC(o.year, o.month - 1, o.day, o.hour, o.minute, o.second, o.millisecond) - t;
  },

  /**
   * The instant of an Oslo wall-clock time, resolved like java.time: in the autumn overlap the earlier
   * (summer-time) instant is used; a time inside the spring gap is moved forward by the gap's length.
   */
  fromLocal(year: number, month: number, day: number, hour: number, minute: number, second = 0): Instant {
    const local = Date.UTC(year, month - 1, day, hour, minute, second);
    const before = Oslo.offset(local - 12 * HOUR);
    const after = Oslo.offset(local + 12 * HOUR);
    const valid = [before, after].filter((off) => Oslo.offset(local - off) === off);
    if (valid.length === 0) return local - before; // in the gap: keep the offset from before the change
    return local - Math.max(...valid); // larger offset = earlier instant
  },

  /** Show times on the 24-hour clock ("09:22", "21:05") instead of "9:22 AM"; follows the 24-hour clock setting. */
  hour24: false,

  /** "9:22 AM", "12:05 AM", "12:30 PM", or "09:22", "00:05", "12:30" on the 24-hour clock. Independent of device locale. */
  time12(t: Instant): string {
    const [time, period] = Oslo.clockParts(t);
    return period ? `${time} ${period}` : time;
  },

  /** Clock parts for the big display clock: ["9:12", "AM"], or ["09:12", ""] on the 24-hour clock. */
  clockParts(t: Instant): [string, string] {
    const o = Oslo.at(t);
    return [`${hourLabel(o.hour)}:${pad2(o.minute)}`, period(o.hour)];
  },

  /** "Tuesday 8 December" (en-GB order, as rendered by the prototype). */
  dateLine(t: Instant): string {
    const o = Oslo.at(t);
    const weekday = new Date(Date.UTC(o.year, o.month - 1, o.day)).getUTCDay();
    return `${DAY_NAMES[weekday]} ${o.day} ${MONTH_NAMES[o.month - 1]}`;
  },

  /** The Oslo calendar date, "YYYY-MM-DD". */
  date(t: Instant): LocalDate {
    const o = Oslo.at(t);
    return `${o.year}-${pad2(o.month)}-${pad2(o.day)}`;
  },

  /** Fractional wall-clock minute of the local day, 0 until 1440. On the two DST days this is not elapsed time. */
  minuteOfDay(t: Instant): number {
    const o = Oslo.at(t);
    return o.hour * 60 + o.minute + (o.second + o.millisecond / 1000) / 60;
  },

  /** "7:05 AM" (or "07:05") for a local minute of the day, rounded to the minute (1440 wraps to midnight). */
  minuteLabel(minuteOfDay: number): string {
    const t = floorMod(Math.round(minuteOfDay), 1440);
    const h = Math.floor(t / 60);
    const p = period(h);
    return `${hourLabel(h)}:${pad2(t % 60)}${p ? ` ${p}` : ''}`;
  },

  /** UTC offset of Oslo at noon on a date, as "+01:00" or "+02:00" (for the MET Sunrise API). */
  offsetId(date: LocalDate): string {
    const [y, m, d] = parseDate(date);
    const minutesOff = Math.round(Oslo.offset(Oslo.fromLocal(y, m, d, 12, 0)) / MINUTE);
    const sign = minutesOff < 0 ? '-' : '+';
    const abs = Math.abs(minutesOff);
    return `${sign}${pad2(Math.floor(abs / 60))}:${pad2(abs % 60)}`;
  },
};

function hourLabel(h: number) {
  if (Oslo.hour24) return pad2(h);
  return String(h % 12 === 0 ? 12 : h % 12);
}

/** "AM"/"PM", or empty on the 24-hour clock. */
function period(h: number) {
  if (Oslo.hour24) return '';
  return h < 12 ? 'AM' : 'PM';
}

/** [year, month 1..12, day] of a "YYYY-MM-DD" date. */
export function parseDate(date: LocalDate): [number, number, number] {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) throw new RangeError(`not a date: ${date}`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

/** Number of days in a month (month 1..12). */
export function lengthOfMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Whole-minute countdowns, defined once so the rounding rules are consistent. */
export const Countdown = {
  /** ceil(d / 60 s). 14:00 -> 14, 13:01 -> 14, 0:00 -> 0, -0:30 -> 0, -1:30 -> -1. */
  ceilMinutes(d: Duration): number {
    return noNegativeZero(-Math.floor(-d / MINUTE));
  },
  /** floor(d / 60 s). 5:59 -> 5, 0:30 -> 0, -0:30 -> -1. */
  floorMinutes(d: Duration): number {
    return noNegativeZero(Math.floor(d / MINUTE));
  },
};
