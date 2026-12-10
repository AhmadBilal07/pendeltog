import { lengthOfMonth, Oslo, type Instant } from './time.ts';

/**
 * Calendar-based seasonal baseline. The artwork interpolates its own month table (Jan–Feb winter …
 * December winter) from this continuous month value, so a day change never jumps. Actual snowfall is
 * a separate weather input.
 *
 * 0.0 = 1 January 00:00, 11.99 = late December, wrapping into January.
 */
export function monthFraction(now: Instant): number {
  const t = Oslo.at(now);
  const dayFrac = t.day - 1 + Oslo.minuteOfDay(now) / 1440;
  return t.month - 1 + dayFrac / lengthOfMonth(t.year, t.month);
}
