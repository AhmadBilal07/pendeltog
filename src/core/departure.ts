import type { Instant } from './time.ts';

export type ServiceStatus =
  | 'ON_TIME'
  | 'DELAYED'
  | 'CANCELLED'
  | 'REPLACEMENT_BUS'
  /** Provider says estimates are expected to be inaccurate (Entur predictionInaccurate). */
  | 'UNCERTAIN'
  /** No real-time data: timetable only, not verified on time. */
  | 'SCHEDULED_ONLY';

export type TrainLength = 'SHORT' | 'NORMAL';

/** One departure from the origin that stops at (and allows alighting at) the destination. */
export interface Departure {
  id: string;
  line: string;
  destination: string;
  scheduled: Instant;
  /** Real-time expected departure. Null when the provider has no real-time data. */
  expected: Instant | null;
  /** Latest confirmed track (real-time quay if changed). Null = not announced. */
  track: string | null;
  scheduledTrack: string | null;
  cancelled: boolean;
  replacementBus: boolean;
  status: ServiceStatus;
  length: TrainLength | null;
  notices: string[];
  airportExpress: boolean;
  /** Provider-supplied boarding point name for replacement buses, if any. */
  boardingLocation: string | null;
}

/** Last successful departure fetch. [demo] marks fixture data, which must never look live. */
export interface DepartureFeed {
  departures: Departure[];
  fetchedAt: Instant;
  demo: boolean;
}

/** An estimate at least this much later than planned counts as a delay; less is on time. */
const LATE_SECONDS = 60;

/** Expected if known, otherwise planned. */
export const effective = (d: Departure): Instant => d.expected ?? d.scheduled;

/** The provider supplied a real-time estimate. */
export const isRealtime = (d: Departure): boolean => d.expected !== null;

/** Positive delay in whole minutes, truncated (59 s late = on time, 4 min 30 s = 4). */
export function delayMinutes(d: Departure): number {
  if (d.expected === null) return 0;
  const s = Math.floor((d.expected - d.scheduled) / 1000);
  return s >= LATE_SECONDS ? Math.floor(s / 60) : 0;
}

export const trackChanged = (d: Departure): boolean =>
  d.track !== null && d.scheduledTrack !== null && d.track !== d.scheduledTrack;

/** Derive a status from provider flags. Order matters: cancellation wins. */
export function deriveStatus(
  cancelled: boolean,
  replacementBus: boolean,
  predictionInaccurate: boolean,
  scheduled: Instant,
  expected: Instant | null,
): ServiceStatus {
  if (cancelled) return 'CANCELLED';
  if (replacementBus) return 'REPLACEMENT_BUS';
  if (predictionInaccurate) return 'UNCERTAIN';
  if (expected === null) return 'SCHEDULED_ONLY';
  if (Math.floor((expected - scheduled) / 1000) >= LATE_SECONDS) return 'DELAYED';
  return 'ON_TIME';
}
