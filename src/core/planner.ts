import { effective, type Departure } from './departure.ts';
import { Countdown, minutes, seconds, type Duration, type Instant } from './time.ts';

export interface PlannerSettings {
  /** Default walk, used when a departure's track is unknown or has no override. */
  walk: Duration;
  /** Per-track walking times (e.g. one track is closer to home). Applied only to the latest confirmed track. */
  trackWalk: Readonly<Record<string, Duration>>;
  buffer: Duration;
  includeAirportExpress: boolean;
  includeReplacementBus: boolean;
  /**
   * The track close to home, if any: it uses its own walk time and may be caught on foot below the running
   * floor. Null means every track needs the running floor.
   */
  nearHomeTrack: string | null;
}

export const DEFAULT_PLANNER: PlannerSettings = {
  walk: minutes(9),
  trackWalk: {},
  buffer: 0,
  includeAirportExpress: false,
  includeReplacementBus: true,
  nearHomeTrack: '6',
};

export const plannerSettings = (overrides: Partial<PlannerSettings> = {}): PlannerSettings => ({ ...DEFAULT_PLANNER, ...overrides });

/** Own-property lookup, so a track called "constructor" or "__proto__" can never hit Object.prototype. */
export function lookup<T>(map: Readonly<Record<string, T>>, key: string): T | undefined {
  return Object.prototype.hasOwnProperty.call(map, key) ? map[key] : undefined;
}

/** Walk for this departure: track override if its track is announced, else the default. Buses never use a track override. */
export function walkFor(s: PlannerSettings, d: Departure): Duration {
  if (d.replacementBus || d.track === null) return s.walk;
  return lookup(s.trackWalk, d.track.trim()) ?? s.walk;
}

export const reachBy = (s: PlannerSettings, d: Departure): Duration => walkFor(s, d) + s.buffer;

export type PlanKind =
  /** A departure can be reached, on foot or by running. */
  | 'CATCHABLE'
  /** The soonest train can no longer be caught but is still close: it stays on the card as "Too late now" until TOO_LATE_UNTIL is left. */
  | 'TOO_LATE'
  /** Trains exist but none can be reached in time; showing the next one with a warning. */
  | 'MAY_MISS'
  /** Nothing upcoming in the loaded data. */
  | 'NONE';

export type SkipReason =
  | 'EARLIER_CANCELLED'
  /** An earlier train is too close to reach, even by running. */
  | 'EARLIER_TOO_TIGHT'
  /** An earlier train can be walked to but is under the running floor on a track without its own walk time. */
  | 'RUN_TOO_SOON';

export interface Plan {
  kind: PlanKind;
  primary: Departure | null;
  /** ceil((effective - now) / 1 min), never negative. */
  departureMinutes: number | null;
  /** floor((effective - now - walk - buffer) / 1 min). Negative for MAY_MISS and for a train that must be run for. */
  leaveMinutes: number | null;
  leaveBy: Instant | null;
  /** Walk used for the primary departure (track-specific when known). */
  primaryWalk: Duration | null;
  skipReason: SkipReason | null;
  /** The earlier departure that was skipped (for the explanation notice). */
  skipped: Departure | null;
  /** The next FOLLOWING_COUNT running departures after the primary, by effective time. */
  following: Departure[];
  /** Up to BOARD_ROWS other upcoming departures for the board, including cancelled ones. */
  board: Departure[];
  /** The primary train is catchable only by running: closer than the walk, but at or above the running floor. */
  mustRun: boolean;
}

/** A train is catchable by running while at least this much time is left; under it, it is "Too late now". */
export const RUN_FLOOR: Duration = minutes(6) + seconds(30);
/** A train that is too late stays on the card until this much time is left, then the next train is shown. */
export const TOO_LATE_UNTIL: Duration = minutes(5);
export const FOLLOWING_COUNT = 3;
/** The board lists every upcoming departure it is given (the rest of the day), up to this many; it scrolls. */
export const BOARD_ROWS = 150;

function compare(a: Departure, b: Departure): number {
  return effective(a) - effective(b) || a.scheduled - b.scheduled || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

export function eligible(all: readonly Departure[], s: PlannerSettings): Departure[] {
  return all.filter((d) => (s.includeAirportExpress || !d.airportExpress) && (s.includeReplacementBus || !d.replacementBus));
}

/** Pure selection logic. Every comparison is on exact instants; only the display rounds to minutes. */
export function plan(all: readonly Departure[], now: Instant, s: PlannerSettings): Plan {
  const seen = new Set<string>();
  const upcoming = eligible(all, s)
    .filter((d) => (seen.has(d.id) ? false : (seen.add(d.id), true)))
    .filter((d) => effective(d) >= now)
    .sort(compare);
  const running = upcoming.filter((d) => !d.cancelled);

  const remaining = (d: Departure) => effective(d) - now;
  const walkReachable = (d: Departure) => remaining(d) >= reachBy(s, d);
  const runReachable = (d: Departure) => remaining(d) >= RUN_FLOOR;
  const nearHome = (d: Departure) => s.nearHomeTrack !== null && d.track?.trim() === s.nearHomeTrack;
  const reachable = (d: Departure) => runReachable(d) || (nearHome(d) && walkReachable(d));
  const tooLate = (d: Departure) => !reachable(d) && remaining(d) >= TOO_LATE_UNTIL;

  // The soonest train that can be caught, or that is too late but still close enough to keep showing.
  const primary = running.find((d) => reachable(d) || tooLate(d)) ?? running[0] ?? null;
  const kind: PlanKind =
    primary === null ? 'NONE' : reachable(primary) ? 'CATCHABLE' : tooLate(primary) ? 'TOO_LATE' : 'MAY_MISS';

  const [skipReason, skipped] = kind === 'CATCHABLE'
    ? explainSkip(takeWhile(upcoming, (d) => d !== primary), reachable, walkReachable)
    : [null, null] as const;

  return {
    kind,
    primary,
    departureMinutes: primary && Countdown.ceilMinutes(effective(primary) - now),
    leaveMinutes: primary && Countdown.floorMinutes(effective(primary) - now - reachBy(s, primary)),
    leaveBy: primary && effective(primary) - reachBy(s, primary),
    primaryWalk: primary && walkFor(s, primary),
    skipReason,
    skipped,
    following: primary ? running.slice(running.indexOf(primary) + 1, running.indexOf(primary) + 1 + FOLLOWING_COUNT) : [],
    board: upcoming.filter((d) => d !== primary).slice(0, BOARD_ROWS),
    mustRun: kind === 'CATCHABLE' && primary !== null && !walkReachable(primary),
  };
}

function takeWhile<T>(list: readonly T[], keep: (item: T) => boolean): T[] {
  const i = list.findIndex((item) => !keep(item));
  return i < 0 ? [...list] : list.slice(0, i);
}

/** Why the departures before the primary were passed over, for the card tag and board notice. */
function explainSkip(
  earlier: Departure[],
  reachable: (d: Departure) => boolean,
  walkReachable: (d: Departure) => boolean,
): readonly [SkipReason | null, Departure | null] {
  const cancelledReachable = earlier.find((d) => d.cancelled && reachable(d));
  const tooTight = earlier.findLast((d) => !d.cancelled);
  const anyCancelled = earlier.findLast((d) => d.cancelled);
  if (cancelledReachable) return ['EARLIER_CANCELLED', cancelledReachable];
  if (tooTight) return [walkReachable(tooTight) ? 'RUN_TOO_SOON' : 'EARLIER_TOO_TIGHT', tooTight];
  if (anyCancelled) return ['EARLIER_CANCELLED', anyCancelled];
  return [null, null];
}
