import type { WeatherKind } from './weather.ts';
import { deriveStatus, type Departure, type TrainLength } from './departure.ts';
import { HOUR, MINUTE, type Instant } from './time.ts';
import type { WeatherFeed } from './weather.ts';

/**
 * Deterministic fixtures for demo mode and tests. Timestamps are fixed instants built from an anchor;
 * they do not move with the lighting clock. Always labelled "Demo data". Line codes are illustrative
 * and make no claim about the real timetable.
 */
export type DemoScenario = 'DELAYED' | 'ON_TIME' | 'CANCELLED_FIRST' | 'TOO_TIGHT' | 'BUS' | 'UNCERTAIN' | 'TRACK_CHANGED' | 'OVERTAKEN' | 'NONE';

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
/** ?demo=<name>: delayed, on-time, cancelled, too-tight, bus, uncertain, track-changed, overtaken, none. Unknown names: null. */
/**
 * ?demo=cycle: a tour for leaving on screen. Every TOUR_STEP the next situation and the next weather, so in time
 * every combination comes round.
 */
export const DEMO_CYCLE = 'CYCLE';
export const TOUR_STEP = 5 * 60_000;
const TOUR_SCENARIOS: DemoScenario[] = ['DELAYED', 'CANCELLED_FIRST', 'TOO_TIGHT', 'BUS', 'UNCERTAIN', 'TRACK_CHANGED', 'OVERTAKEN', 'ON_TIME', 'NONE'];
const TOUR_WEATHER: WeatherKind[] = ['CLEAR', 'LIGHT_SNOW', 'PARTLY', 'RAIN', 'FOG', 'HEAVY_SNOW', 'CLOUDY', 'THUNDER', 'SLEET', 'SHOWERS'];
export function tourStep(now: Instant): { step: number; scenario: DemoScenario; weather: WeatherKind } {
  const step = Math.floor(now / TOUR_STEP);
  return { step, scenario: TOUR_SCENARIOS[step % TOUR_SCENARIOS.length]!, weather: TOUR_WEATHER[step % TOUR_WEATHER.length]! };
}

export function parseDemoScenario(value: string | null): DemoScenario | typeof DEMO_CYCLE | null {
  if (!value) return null;
  if (value.trim().toLowerCase() === 'cycle') return DEMO_CYCLE;
  const key = value.trim().toUpperCase().replace(/-/g, '_');
  const name = key === 'CANCELLED' ? 'CANCELLED_FIRST' : key;
  const all: DemoScenario[] = ['DELAYED', 'ON_TIME', 'CANCELLED_FIRST', 'TOO_TIGHT', 'BUS', 'UNCERTAIN', 'TRACK_CHANGED', 'OVERTAKEN', 'NONE'];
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
    // 20 minutes late: it now leaves at +34, after the on-time RE10 at +25.
    OVERTAKEN: () => dep('demo-1', 'R11', 'Eidsvoll', anchor, 14, 34, '3'),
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

/** Sample weather for demo mode, as MET would report it: [symbol, temperature, wind m/s, cloud %, rain/snow mm per hour]. */
const DEMO_WEATHER = {
  CLEAR: ['clearsky_day', -5, 1.6, 4, 0],
  PARTLY: ['partlycloudy_day', -3, 2.5, 45, 0],
  CLOUDY: ['cloudy', -1, 3, 95, 0],
  FOG: ['fog', 1, 0.5, 100, 0],
  LIGHT_SNOW: ['lightsnow', -3, 3, 100, 0.4],
  HEAVY_SNOW: ['heavysnow', -6, 6, 100, 3],
  RAIN: ['rain', 6, 4, 100, 1.2],
  SLEET: ['sleet', 1, 5, 100, 1],
  THUNDER: ['rainandthunder', 14, 7, 100, 4],
  SHOWERS: ['rainshowers_day', 8, 4, 70, 0.8],
} as const satisfies Record<WeatherKind, readonly [string, number, number, number, number]>;

/** &weather=<name>: clear, partly, cloudy, fog, light-snow, heavy-snow, rain, sleet, thunder, showers. Unknown: null. */
/**
 * &weather=cycle: every kind of weather in one day, by the hour (Oslo time), with clear skies at night for the
 * moon and around noon for the sun.
 */
const WEATHER_DAY: readonly [number, WeatherKind][] = [
  [0, 'CLEAR'], [3, 'FOG'], [5, 'PARTLY'], [7, 'LIGHT_SNOW'], [9, 'HEAVY_SNOW'], [11, 'CLEAR'],
  [13, 'CLOUDY'], [15, 'SLEET'], [17, 'RAIN'], [19, 'SHOWERS'], [21, 'THUNDER'], [22, 'CLEAR'],
];
export const WEATHER_CYCLE = 'CYCLE';
export type DemoWeather = WeatherKind | typeof WEATHER_CYCLE;

export function cycleWeather(minuteOfDay: number): WeatherKind {
  let kind: WeatherKind = 'CLEAR';
  for (const [hour, k] of WEATHER_DAY) if (minuteOfDay >= hour * 60) kind = k;
  return kind;
}

export function parseDemoWeather(value: string | null): DemoWeather | null {
  if (!value) return null;
  if (value.trim().toLowerCase() === 'cycle') return WEATHER_CYCLE;
  const key = value.trim().toUpperCase().replace(/-/g, '_');
  const name = key === 'SNOW' ? 'LIGHT_SNOW' : key;
  return name in DEMO_WEATHER ? (name as WeatherKind) : null;
}

export function demoWeather(anchor: Instant, kind: WeatherKind = 'CLEAR'): WeatherFeed {
  const [symbolCode, temperatureC, windSpeedMs, cloudAreaFraction, precipitationNextHourMm] = DEMO_WEATHER[kind];
  return {
    steps: Array.from({ length: 7 }, (_, h) => ({
      time: anchor + (h - 1) * HOUR,
      temperatureC, windSpeedMs, cloudAreaFraction, symbolCode, precipitationNextHourMm,
    })),
    updatedAt: anchor, fetchedAt: anchor, expires: null, lastModified: null,
  };
}
