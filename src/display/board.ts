import { delayMinutes, effective, type DepartureFeed } from '../core/departure.ts';
import { reachBy, RUN_FLOOR, TOO_LATE_UNTIL, walkFor, type Plan, type PlannerSettings } from '../core/planner.ts';
import { MINUTE, Oslo, SECOND, type Duration, type Instant } from '../core/time.ts';
import { leaveText, lineName, trackText, type LeaveText } from './format.ts';
import { BOARD_TIMEOUT, type DisplayInputs } from './inputs.ts';
import type { BoardRow, BoardView, RowTone } from './state.ts';

/** The leave-by bar drains over 20 minutes. */
const LEAVE_BAR_SECONDS = 20 * 60;
const MAX_NOTICES = 4;

/** The departure board: highlighted train, notices, the other departures and the auto-close timer. */
export function buildBoard(i: DisplayInputs, plan: Plan | null, feed: DepartureFeed | null, stale: boolean, planner: PlannerSettings): BoardView {
  const now = i.now;
  const p = plan?.primary ?? null;
  const leave: LeaveText = plan ? leaveText(plan) : { text: '—', urgent: false };
  const timeLeft = i.board.closesAt !== null ? Math.max(0, i.board.closesAt - now) : 0;
  const timerSeconds = Math.ceil(timeLeft / SECOND);
  // Exact seconds to leave-by, not whole minutes, so the bar moves smoothly.
  const leaveSecondsLeft = plan?.leaveBy != null ? Math.trunc(plan.leaveBy - now) / SECOND : 0;
  // Only what helps catch it: the line, and any delay (shown in red). The track stands above the leave text.
  const details = p === null || plan === null ? '' : lineName(p);
  const delay = p !== null && plan !== null && delayMinutes(p) > 0 ? `+${delayMinutes(p)} min` : '';

  return {
    open: i.board.open,
    timerLabel: `Closes in ${timerSeconds} s`,
    timerFraction: Math.min(1, Math.max(0, timeLeft / BOARD_TIMEOUT)),
    title: `${i.originName} → ${i.destinationName}`,
    featureLabel: featureLabel(plan),
    featureTime: p ? Oslo.time12(effective(p)) : '—',
    featureDetails: details,
    featureDelay: delay,
    featureTrack: p ? trackText(p) : '',
    featureLeave: leave.text.toUpperCase(),
    featureLeaveUrgent: leave.urgent,
    progress: Math.min(1, Math.max(0, leaveSecondsLeft / LEAVE_BAR_SECONDS)),
    footer: footer(i, feed),
    rowsEmpty: feed === null ? '' : 'No other departures in the loaded window',
    notices: notices(i, plan, feed, stale, planner),
    rows: rows(plan, planner, now),
  };
}

/** "6:30" for 6 minutes 30 seconds. */
const clock = (d: Duration) => `${Math.floor(d / MINUTE)}:${String(Math.floor(d / SECOND) % 60).padStart(2, '0')}`;

function featureLabel(plan: Plan | null): string {
  switch (plan?.kind) {
    case 'TOO_LATE': return 'Next departure · too late';
    case 'MAY_MISS': return 'Next departure · may miss';
    case 'NONE': return 'No upcoming trains';
    default: return 'Next catchable service';
  }
}

function footer(i: DisplayInputs, feed: DepartureFeed | null): string {
  if (feed?.demo || i.settings.dataMode === 'DEMO') return 'Demo data · not live';
  // Short, to fit beside "Closes in" on a phone; the Entur and MET Norway credit is in Settings.
  if (feed) return `Updated ${Oslo.time12(feed.fetchedAt)}`;
  return 'Entur · MET Norway';
}

function notices(i: DisplayInputs, plan: Plan | null, feed: DepartureFeed | null, stale: boolean, planner: PlannerSettings): string[] {
  const out: string[] = [];
  if (feed?.demo) out.push('Demo mode: these departures are sample data, not live information.');
  if (stale && feed) out.push(`Live updates unavailable since ${Oslo.time12(feed.fetchedAt)}. Times may be out of date.`);
  if (!feed) out.push(i.departureError !== null ? 'Departures could not be loaded. Retrying automatically.' : 'Loading departures…');

  const p = plan?.primary ?? null;
  if (plan && p) {
    const skipped = plan.skipped;
    if (skipped) {
      const at = `The ${Oslo.time12(skipped.scheduled)} ${lineName(skipped)}`;
      switch (plan.skipReason) {
        case 'EARLIER_CANCELLED':
          out.push(`${at} is cancelled. The next catchable train is on the main screen.`);
          break;
        case 'EARLIER_TOO_TIGHT':
          out.push(`${at} leaves too soon for a ${Math.floor(walkFor(planner, skipped) / MINUTE)}-minute walk${skipped.track !== null ? ` to track ${skipped.track}` : ''}.`);
          break;
        case 'RUN_TOO_SOON':
          out.push(`${at} is under ${clock(RUN_FLOOR)} away, too soon to walk${skipped.track !== null ? ` to track ${skipped.track}` : ''}. The next catchable train is on the main screen.`);
          break;
        default:
          break;
      }
    }
    if (plan.kind === 'TOO_LATE') out.push(`The ${Oslo.time12(p.scheduled)} ${lineName(p)} is too close to catch. The next train is shown once it is under ${clock(TOO_LATE_UNTIL)} away.`);
    if (plan.kind === 'MAY_MISS') out.push('No loaded departure can be reached in time from home.');
    if (p.replacementBus) {
      out.push(p.boardingLocation
        ? `Replacement bus from ${p.boardingLocation}. Walking time to the bus stop is not verified.`
        : 'Replacement bus. Boarding point not announced; walking time to the bus stop is not verified.');
    }
    if (p.status === 'UNCERTAIN') out.push('The departure estimate is uncertain. Allow additional time.');
    if (p.status === 'SCHEDULED_ONLY') out.push('No live data for this departure; showing the timetable.');
    out.push(...p.notices);
  } else if (plan?.kind === 'NONE') {
    out.push(`No upcoming departures to ${i.destinationName} were found.`);
  }
  for (const d of plan?.board ?? []) {
    if (d.cancelled && d.id !== plan?.skipped?.id) out.push(`The ${Oslo.time12(d.scheduled)} ${lineName(d)} is cancelled.`);
  }
  return [...new Set(out)].slice(0, MAX_NOTICES);
}

function rows(plan: Plan | null, planner: PlannerSettings, now: Instant): BoardRow[] {
  return (plan?.board ?? []).map((d) => {
    let status: string;
    let tone: RowTone;
    const leaveBy = effective(d) - reachBy(planner, d);
    if (d.cancelled) [status, tone] = ['Cancelled', 'late'];
    else if (d.replacementBus) [status, tone] = ['Bus replacement', 'late'];
    // Past its leave-by time: catchable only by running, or not at all.
    else if (leaveBy < now) [status, tone] = effective(d) - now >= RUN_FLOOR ? ['Run now', 'late'] : ['Too late to catch', 'late'];
    else if (d.status === 'UNCERTAIN') [status, tone] = ['Uncertain', 'late'];
    else if (delayMinutes(d) > 0) [status, tone] = [`+${delayMinutes(d)} min late`, 'late'];
    else if (d.status === 'SCHEDULED_ONLY') [status, tone] = ['Scheduled', 'muted'];
    else [status, tone] = [`Leave by ${Oslo.time12(effective(d) - reachBy(planner, d))}`, 'muted'];
    return {
      time: Oslo.time12(d.scheduled), // the timetable time; the status says how late
      line: lineName(d),
      dest: d.destination,
      status,
      statusClass: tone,
      track: d.cancelled || d.replacementBus ? '—' : d.track ?? '—',
      cancelled: d.cancelled,
      next: d === plan?.primary,
    };
  });
}
