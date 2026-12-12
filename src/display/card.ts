import { delayMinutes, type DepartureFeed } from '../core/departure.ts';
import type { Plan } from '../core/planner.ts';
import { Oslo } from '../core/time.ts';
import { feedTags, leaveText, lineName, minutesText, trackText } from './format.ts';
import type { CardView, Tag } from './state.ts';

const MAX_TAGS = 3;

/** The "Next to …" card. */
/**
 * problem: why departures are not updating ("No internet" or "Entur unavailable"), or null. The last known times
 * stay as a timetable, the leave text gives the problem, and a tag says when the times are from.
 */
export function buildCard(plan: Plan | null, feed: DepartureFeed | null, problem: string | null, routeLabel: string): CardView {
  if (plan === null || feed === null) return waitingForData(problem, routeLabel);
  const offline = problem !== null;
  const p = plan.primary;
  if (p === null || plan.kind === 'NONE') return noTrains(feed, problem, routeLabel);

  const label = plan.skipReason !== null ? `Next catchable to ${routeLabel}` : `Next to ${routeLabel}`;
  const leave = problem !== null ? { text: problem, urgent: true } : leaveText(plan);
  const delay = delayMinutes(p) > 0 ? `+${delayMinutes(p)} min` : null; // shown in red after the line
  const tags: Tag[] = feedTags(feed, offline);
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
  // The timetable time, with any delay shown beside it in red ("12:10 PM · +4 min"): never time and delay added up.
  const [time, period] = Oslo.clockParts(p.scheduled);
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

function waitingForData(problem: string | null, routeLabel: string): CardView {
  return {
    label: `Next to ${routeLabel}`,
    time: '—',
    period: '',
    info: problem !== null ? 'Departures unavailable' : 'Loading departures…',
    track: 'Track —',
    leave: problem ?? '',
    leaveUrgent: false,
    a11y: problem !== null ? `Departures unavailable, ${problem.toLowerCase()}` : 'Loading departures',
    tags: problem !== null ? [{ text: problem, kind: 'alert' }] : [],
  };
}

function noTrains(feed: DepartureFeed, problem: string | null, routeLabel: string): CardView {
  const offline = problem !== null;
  return {
    label: `Next to ${routeLabel}`,
    time: '—',
    period: '',
    info: 'No upcoming trains',
    track: 'Track —',
    leave: problem ?? '—',
    leaveUrgent: offline,
    a11y: `No upcoming trains to ${routeLabel}`,
    tags: feedTags(feed, offline),
  };
}
