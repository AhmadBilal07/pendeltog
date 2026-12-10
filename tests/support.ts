import { deriveStatus, type Departure } from '../src/core/departure.ts';
import { Oslo, type Instant } from '../src/core/time.ts';

/** Oslo local wall time -> instant (resolves DST the java.time way). */
export const oslo = (y: number, mo: number, d: number, h: number, mi: number, s = 0): Instant => Oslo.fromLocal(y, mo, d, h, mi, s);

export interface TrainOptions {
  expected?: Instant | null;
  line?: string;
  track?: string | null;
  scheduledTrack?: string | null;
  cancelled?: boolean;
  bus?: boolean;
  inaccurate?: boolean;
  airport?: boolean;
}

/** A departure for tests; `expected` defaults to on time and `scheduledTrack` to `track`. */
export function train(id: string, scheduled: Instant, o: TrainOptions = {}): Departure {
  const expected = o.expected !== undefined ? o.expected : scheduled;
  const track = o.track !== undefined ? o.track : '3';
  const cancelled = o.cancelled ?? false;
  const bus = o.bus ?? false;
  return {
    id, line: o.line ?? 'R11', destination: 'Eidsvoll', scheduled, expected,
    track, scheduledTrack: o.scheduledTrack !== undefined ? o.scheduledTrack : track,
    cancelled, replacementBus: bus,
    status: deriveStatus(cancelled, bus, o.inaccurate ?? false, scheduled, expected),
    length: null, notices: [], airportExpress: o.airport ?? false, boardingLocation: null,
  };
}
