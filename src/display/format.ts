import type { Departure, DepartureFeed } from '../core/departure.ts';
import type { Plan } from '../core/planner.ts';
import { Oslo } from '../core/time.ts';
import type { Tag } from './state.ts';

/** The leave instruction shown on the card and the board, and whether it should look urgent. */
export interface LeaveText { text: string; urgent: boolean }

/** Text shared by the card and the board, so each phrase is defined once. */
export const lineName = (d: Departure) => (d.replacementBus && d.line.trim() === '' ? 'Bus' : d.line);

/** "Track 4", "Bus replacement" or "Track —". */
export function trackText(d: Departure): string {
  if (d.replacementBus) return 'Bus replacement';
  return d.track !== null ? `Track ${d.track}` : 'Track —';
}

/** Same, short enough for the narrow "After that" box: "Track 4", "Bus" or "Track —". */
export const trackShort = (d: Departure) => (d.replacementBus ? 'Bus' : trackText(d));

/** "1 minute", "5 minutes" (screen readers). */
export const minutesText = (n: number) => (n === 1 ? `${n} minute` : `${n} minutes`);

/** Demo and offline markers; shown on the card whenever the feed is not live and fresh. */
export function feedTags(feed: DepartureFeed, stale: boolean): Tag[] {
  const tags: Tag[] = [];
  if (feed.demo) tags.push({ text: 'Demo data', kind: 'alert' });
  if (stale) tags.push({ text: `Times from ${Oslo.time12(feed.fetchedAt)} · may have changed`, kind: 'alert' });
  return tags;
}

/** From this many minutes the card says when to leave ("Leave at 5:56 AM") instead of counting down. */
export const LEAVE_AT_FROM_MINUTES = 60;

/** Leave instruction. Uncertain and bus departures get "~" rather than a confident number. */
export function leaveText(plan: Plan): LeaveText {
  const p = plan.primary;
  const leave = plan.leaveMinutes;
  if (p === null || leave === null) return { text: '—', urgent: false };
  if (plan.kind === 'TOO_LATE') return { text: 'Too late now', urgent: true };
  if (plan.kind === 'MAY_MISS') return { text: 'May miss train', urgent: true };
  const approx = p.status === 'UNCERTAIN' || p.replacementBus;
  if (plan.mustRun) return { text: 'Run now', urgent: true };
  if (leave <= 0) return { text: 'Leave now', urgent: true };
  // An hour or more away (the first train of the morning, say): the time to leave reads better than "345 min".
  if (leave >= LEAVE_AT_FROM_MINUTES && plan.leaveBy !== null) {
    return { text: `Leave at ${approx ? '~' : ''}${Oslo.time12(plan.leaveBy)}`, urgent: false };
  }
  return { text: approx ? `Leave in ~${leave} min` : `Leave in ${leave} min`, urgent: false };
}
