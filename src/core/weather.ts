import { HOUR, MINUTE, type Instant } from './time.ts';

/** The ten weather scenes the approved artwork supports. `js` matches the prototype's weather table keys. */
export const WEATHER_KINDS = {
  CLEAR: { js: 'clear', label: 'Clear', precipitating: false },
  PARTLY: { js: 'partly', label: 'Partly cloudy', precipitating: false },
  CLOUDY: { js: 'cloudy', label: 'Cloudy', precipitating: false },
  FOG: { js: 'fog', label: 'Fog', precipitating: false },
  LIGHT_SNOW: { js: 'snow', label: 'Light snow', precipitating: true },
  HEAVY_SNOW: { js: 'heavySnow', label: 'Heavy snow', precipitating: true },
  RAIN: { js: 'rain', label: 'Rain', precipitating: true },
  SLEET: { js: 'sleet', label: 'Sleet', precipitating: true },
  THUNDER: { js: 'thunder', label: 'Thunder', precipitating: true },
  SHOWERS: { js: 'showers', label: 'Rain showers', precipitating: true },
} as const;

export type WeatherKind = keyof typeof WEATHER_KINDS;

/** One forecast step from MET Locationforecast (forecast, not an observation). */
export interface WeatherForecast {
  /** Start of the forecast step this value describes. */
  time: Instant;
  temperatureC: number | null;
  windSpeedMs: number | null;
  cloudAreaFraction: number | null;
  symbolCode: string | null;
  precipitationNextHourMm: number | null;
}

export interface WeatherFeed {
  steps: WeatherForecast[];
  /** Model run time reported by MET (meta.updated_at). */
  updatedAt: Instant | null;
  fetchedAt: Instant;
  /** From the Expires header. */
  expires: Instant | null;
  lastModified: string | null;
}

/** The step covering `now`: the latest step that has started, if under 3 h old; else one starting within the hour. */
export function currentForecast(feed: WeatherFeed, now: Instant): WeatherForecast | null {
  let started: WeatherForecast | null = null;
  let next: WeatherForecast | null = null;
  for (const s of feed.steps) {
    if (s.time <= now) { if (!started || s.time > started.time) started = s; }
    else if (!next || s.time < next.time) next = s;
  }
  if (started && now - started.time < 3 * HOUR) return started;
  if (next && Math.floor((next.time - now) / MINUTE) <= 60) return next;
  return null;
}

/** Map a MET symbol_code (e.g. "lightrainshowers_day") onto one of the ten scenes. */
export function weatherKind(symbol: string | null, cloudFraction: number | null, precipMm: number | null): WeatherKind {
  const base = symbol?.split('_')[0]?.toLowerCase() ?? null;
  if (base === null) {
    if (cloudFraction === null) return 'CLEAR';
    return cloudFraction < 20 ? 'CLEAR' : cloudFraction < 75 ? 'PARTLY' : 'CLOUDY';
  }
  if (base.includes('thunder')) return 'THUNDER';
  if (base.includes('sleet')) return 'SLEET';
  if (base.includes('snow')) {
    if (base.startsWith('heavy') || (precipMm ?? 0) >= 1.5) return 'HEAVY_SNOW';
    return 'LIGHT_SNOW';
  }
  if (base.includes('rainshowers')) return 'SHOWERS';
  if (base.includes('rain')) return 'RAIN';
  if (base === 'fog') return 'FOG';
  if (base === 'cloudy') return 'CLOUDY';
  if (base === 'partlycloudy' || base === 'fair') return 'PARTLY';
  if (base === 'clearsky') return 'CLEAR';
  return weatherKind(null, cloudFraction, precipMm);
}

/**
 * Wind chill (Environment Canada / NWS metric formula, as used by MET Norway's "føles som"),
 * valid for T <= 10 °C and wind >= 4.8 km/h. Returns null when the formula does not apply.
 */
export function windChill(tempC: number, windMs: number): number | null {
  const v = windMs * 3.6;
  if (tempC > 10 || v < 4.8) return null;
  const vp = v ** 0.16;
  const wc = 13.12 + 0.6215 * tempC - 11.37 * vp + 0.3965 * tempC * vp;
  return wc < tempC ? wc : null;
}

/** Rounds half up, like Kotlin's roundToInt (and without producing -0). */
const roundToInt = (x: number) => Math.round(x) || 0;

/** "−5°", "+4°", "0°" with a true minus sign, like the approved design. */
export function degrees(c: number): string {
  const r = roundToInt(c);
  return r < 0 ? `−${-r}°` : `${r}°`; // no plus sign: a positive temperature reads plainly
}

export function weatherDetail(f: WeatherForecast, kind: WeatherKind): string {
  const parts: string[] = [];
  const precip = f.precipitationNextHourMm;
  const t = f.temperatureC;
  const w = f.windSpeedMs;
  if (WEATHER_KINDS[kind].precipitating && precip !== null && precip > 0) {
    parts.push(`${precip.toFixed(1)} mm next hour`);
  } else if (t !== null && w !== null) {
    const wc = windChill(t, w);
    if (wc !== null) parts.push(`Feels ${degrees(wc)}`);
  }
  if (parts.length === 0 && kind === 'CLOUDY' && f.cloudAreaFraction !== null) {
    parts.push(`Cloud cover ${roundToInt(f.cloudAreaFraction)}%`);
  }
  if (w !== null) parts.push(`Wind ${roundToInt(w)} m/s`);
  return parts.join(' · ');
}
