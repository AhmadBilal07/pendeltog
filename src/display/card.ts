import { delayMinutes, effective, type DepartureFeed } from '../core/departure.ts';
import type { Plan } from '../core/planner.ts';
import { Oslo } from '../core/time.ts';
import { feedTags, leaveText, lineName, minutesText, trackText } from './format.ts';
import type { CardView, Tag } from './state.ts';

const MAX_TAGS = 3;

/** The "Next to …" card. */
export function buildCard(plan: Plan | null, feed: DepartureFeed | null, error: string | null, stale: boolean, routeLabel: string): CardView {
  if (plan === null || feed === null) return waitingForData(error !== null, routeLabel);
  const p = plan.primary;
  if (p === null || plan.kind === 'NONE') return noTrains(feed, stale, routeLabel);

  const label = plan.skipReason !== null ? `Next catchable to ${routeLabel}` : `Next to ${routeLabel}`;
  const leave = leaveText(plan);
  const delay = delayMinutes(p) > 0 ? `Delayed ${delayMinutes(p)}min` : null;
  const tags: Tag[] = feedTags(feed, stale);
  if (p.status === 'UNCERTAIN') tags.push({ text: 'Estimate uncertain', kind: 'alert' });
  if (p.status === 'REPLACEMENT_BUS') tags.push({ text: p.boardingLocation ? `Bus from ${p.boardingLocation}` : 'Bus stop not announced', kind: 'alert' });
  if (plan.skipReason === 'EARLIER_CANCELLED') {
    // Name the train, so it is clear which one is not running: "9:22 AM R11 cancelled".
    const c = plan.skipped;
    tags.push({ text: c ? `${Oslo.time12(c.scheduled)} ${lineName(c)} cancelled` : 'Earlier train cancelled', kind: 'alert' });
  }
  if (plan.skipReason === 'EARLIER_TOO_TIGHT') tags.push({ text: 'Earlier train too tight', kind: 'alert' });
  if (plan.skipReason === 'RUN_TOO_SOON') tags.push({ text: 'Earlier train too late to catch', kind: 'alert' });

  const minutes = plan.departureMinutes ?? 0;
  const [time, period] = Oslo.clockParts(effective(p));
  const track = trackText(p);
  let a11y = `${label}: ${lineName(p)} at ${Oslo.time12(p.scheduled)}, departs in ${minutesText(minutes)}`;
  if (delay !== null) a11y += `, delayed ${minutesText(delayMinutes(p))}`;
  a11y += `. ${track}. ${leave.text}. Tap for departure board.`;

  return {
    label,
    time,
    period,
    info: lineName(p),
    ...(delay !== null ? { delay } : {}),
    track,
    leave: leave.text,
    leaveUrgent: leave.urgent,
    a11y,
    tags: tags.slice(0, MAX_TAGS),
  };
}

function waitingForData(offline: boolean, routeLabel: string): CardView {
  return {
    label: `Next to ${routeLabel}`,
    time: '—',
    period: '',
    info: offline ? 'Departures unavailable' : 'Loading departures…',
    track: 'Track —',
    leave: offline ? 'Offline' : '',
    leaveUrgent: false,
    a11y: offline ? 'Departures unavailable, no connection' : 'Loading departures',
    tags: offline ? [{ text: 'No connection', kind: 'alert' }] : [],
  };
}

function noTrains(feed: DepartureFeed, stale: boolean, routeLabel: string): CardView {
  return {
    label: `Next to ${routeLabel}`,
    time: '—',
    period: '',
    info: 'No upcoming trains',
    track: 'Track —',
    leave: '—',
    leaveUrgent: false,
    a11y: `No upcoming trains to ${routeLabel}`,
    tags: feedTags(feed, stale),
  };
}
