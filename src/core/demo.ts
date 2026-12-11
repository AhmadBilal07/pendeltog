import { deriveStatus, type Departure, type TrainLength } from './departure.ts';
import { HOUR, MINUTE, type Instant } from './time.ts';
import type { WeatherFeed } from './weather.ts';

/**
 * Deterministic fixtures for demo mode and tests. Timestamps are fixed instants built from an anchor;
 * they do not move with the lighting clock. Always labelled "Demo data". Line codes are illustrative
 * and make no claim about the real timetable.
 */
export type DemoScenario = 'DELAYED' | 'ON_TIME' | 'CANCELLED_FIRST' | 'TOO_TIGHT' | 'BUS' | 'UNCERTAIN' | 'TRACK_CHANGED' | 'NONE';

interface DemoOptions {
  schedTrack?: string | null;
  cancelled?: boolean;
  bus?: boolean;
  inaccurate?: boolean;
  length?: TrainLength | null;
  notices?: string[];
}

function dep(
  id: string, line: string, dest: string, anchor: Instant, schedMin: number, expMin: number | null,
  track: string | null, o: DemoOptions = {},
): Departure {
  const { cancelled = false, bus = false, inaccurate = false } = o;
  const s = anchor + schedMin * MINUTE;
  const e = expMin === null ? null : anchor + expMin * MINUTE;
  return {
    id, line, destination: dest, scheduled: s, expected: e,
    track: bus ? null : track,
    scheduledTrack: bus ? null : o.schedTrack !== undefined ? o.schedTrack : track,
    cancelled, replacementBus: bus,
    status: deriveStatus(cancelled, bus, inaccurate, s, e),
    length: o.length ?? null,
    notices: o.notices ?? [],
    boardingLocation: bus ? 'Drammen stasjon, stop A' : null,
  };
}

/**
 * The brief's reference fixture when anchor = 9:12 AM: R11 scheduled 9:22, expected 9:26,
 * so 14 min to departure and "Leave in 5 min" with a 9-minute walk.
 */
/** ?demo=<name>: delayed, on-time, cancelled, too-tight, bus, uncertain, track-changed, none. Unknown names: null. */
export function parseDemoScenario(value: string | null): DemoScenario | null {
  if (!value) return null;
  const key = value.trim().toUpperCase().replace(/-/g, '_');
  const name = key === 'CANCELLED' ? 'CANCELLED_FIRST' : key;
  const all: DemoScenario[] = ['DELAYED', 'ON_TIME', 'CANCELLED_FIRST', 'TOO_TIGHT', 'BUS', 'UNCERTAIN', 'TRACK_CHANGED', 'NONE'];
  return all.includes(name as DemoScenario) ? (name as DemoScenario) : null;
}

export function demoDepartures(anchor: Instant, scenario: DemoScenario = 'DELAYED'): Departure[] {
  if (scenario === 'NONE') return [];
  const first = {
    DELAYED: () => dep('demo-1', 'R11', 'Eidsvoll', anchor, 10, 14, '3', { length: 'SHORT' }),
    ON_TIME: () => dep('demo-1', 'R11', 'Eidsvoll', anchor, 14, 14, '3', { length: 'NORMAL' }),
    CANCELLED_FIRST: () => dep('demo-1', 'R11', 'Eidsvoll', anchor, 14, null, '3', {
      cancelled: true, notices: ['Sample notice: R11 is cancelled due to a signal fault.'],
    }),
    TOO_TIGHT: () => dep('demo-1', 'R11', 'Eidsvoll', anchor, 5, 5, '3'),
    BUS: () => dep('demo-1', 'Bus', 'Oslo S', anchor, 14, 14, null, { bus: true }),
    UNCERTAIN: () => dep('demo-1', 'R11', 'Eidsvoll', anchor, 14, 17, '3', { inaccurate: true }),
    TRACK_CHANGED: () => dep('demo-1', 'R11', 'Eidsvoll', anchor, 14, 14, '4', { schedTrack: '3' }),
  }[scenario]();
  return [
    first,
    dep('demo-2', 'RE10', 'Lillehammer', anchor, 25, 25, '2'),
    dep('demo-3', 'R12', 'Eidsvoll', anchor, 34, 36, '3'),
    dep('demo-4', 'R13', 'Dal', anchor, 47, 47, '5'),
    dep('demo-5', 'RE11', 'Eidsvoll', anchor, 55, null, '3'),
    dep('demo-6', 'RE10', 'Lillehammer', anchor, 70, 70, '2'),
    dep('demo-7', 'R12', 'Eidsvoll', anchor, 77, 77, '3'),
  ];
}

export function demoWeather(anchor: Instant): WeatherFeed {
  return {
    steps: Array.from({ length: 7 }, (_, h) => ({
      time: anchor + (h - 1) * HOUR,
      temperatureC: -5, windSpeedMs: 1.6, cloudAreaFraction: 4, symbolCode: 'clearsky_day', precipitationNextHourMm: 0,
    })),
    updatedAt: anchor, fetchedAt: anchor, expires: null, lastModified: null,
  };
}
