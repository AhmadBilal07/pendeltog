import { MINUTE, Oslo, parseDate, type Instant, type LocalDate } from './time.ts';

/** Where a SolarDay came from. */
export type SolarSource = 'CALCULATED' | 'MET';

export const solarSourceLabel = (s: SolarSource) => (s === 'MET' ? 'MET Norway' : 'calculated');

/** Tolerant of values written by older versions ("MET Norway"). */
export const parseSolarSource = (value: unknown): SolarSource => (value === 'MET' || value === 'MET Norway' ? 'MET' : 'CALCULATED');

/** Sunrise/sunset as fractional local (Oslo) minutes of the day. */
export interface SolarDay {
  date: LocalDate;
  sunriseMinute: number;
  sunsetMinute: number;
  source: SolarSource;
}

/**
 * NOAA solar position algorithm (sunrise/sunset with a -0.833° refraction-corrected horizon).
 * Accuracy is about a minute at Norwegian latitudes, which is ample for lighting.
 * Used as the offline fallback for MET Sunrise 3.0. Returns null for midnight sun / polar night.
 */
export function solarDay(date: LocalDate, lat: number, lon: number): SolarDay | null {
  const rise = event(date, lat, lon, true);
  const set = event(date, lat, lon, false);
  if (rise === null || set === null) return null;
  return { date, sunriseMinute: Oslo.minuteOfDay(rise), sunsetMinute: Oslo.minuteOfDay(set), source: 'CALCULATED' };
}

const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;

/** The sun's declination (radians) and the equation of time (minutes) at noon UTC of the date. */
function geometry(date: LocalDate): { y: number; m: number; d: number; decl: number; eqTime: number } {
  const [y, m, d] = parseDate(date);
  // Julian century at noon UTC of the date.
  const noonUtc = Date.UTC(y, m - 1, d, 12);
  const jd = noonUtc / 1000 / 86400 + 2440587.5;
  const jc = (jd - 2451545.0) / 36525.0;
  const l0 = (((280.46646 + jc * (36000.76983 + jc * 0.0003032)) % 360) + 360) % 360;
  const ma = 357.52911 + jc * (35999.05029 - 0.0001537 * jc);
  const e = 0.016708634 - jc * (0.000042037 + 0.0000001267 * jc);
  const mr = rad(ma);
  const c = Math.sin(mr) * (1.914602 - jc * (0.004817 + 0.000014 * jc)) + Math.sin(2 * mr) * (0.019993 - 0.000101 * jc) + Math.sin(3 * mr) * 0.000289;
  const trueLong = l0 + c;
  const omega = 125.04 - 1934.136 * jc;
  const appLong = trueLong - 0.00569 - 0.00478 * Math.sin(rad(omega));
  const eps0 = 23.0 + (26.0 + (21.448 - jc * (46.815 + jc * (0.00059 - jc * 0.001813))) / 60.0) / 60.0;
  const eps = eps0 + 0.00256 * Math.cos(rad(omega));
  const decl = Math.asin(Math.sin(rad(eps)) * Math.sin(rad(appLong)));
  const yy = Math.tan(rad(eps / 2)) ** 2;
  const l0r = rad(l0);
  const eqTime = 4 * deg(
    yy * Math.sin(2 * l0r) - 2 * e * Math.sin(mr) + 4 * e * yy * Math.sin(mr) * Math.cos(2 * l0r) -
      0.5 * yy * yy * Math.sin(4 * l0r) - 1.25 * e * e * Math.sin(2 * mr),
  );
  return { y, m, d, decl, eqTime };
}

function event(date: LocalDate, lat: number, lon: number, rising: boolean): Instant | null {
  const { y, m, d, decl, eqTime } = geometry(date);
  const cosHa = Math.cos(rad(90.833)) / (Math.cos(rad(lat)) * Math.cos(decl)) - Math.tan(rad(lat)) * Math.tan(decl);
  if (cosHa < -1 || cosHa > 1) return null; // midnight sun / polar night
  const ha = deg(Math.acos(cosHa));
  const solarNoonMin = 720 - 4 * lon - eqTime;
  const minutesUtc = rising ? solarNoonMin - ha * 4 : solarNoonMin + ha * 4;
  return Date.UTC(y, m - 1, d) + Math.trunc(minutesUtc * MINUTE);
}

/** How high and low the sun gets on a date at a place, in degrees, and when it is highest (local minute). */
export interface SunPath {
  highest: number;
  lowest: number;
  noonMinute: number;
}

export function sunPath(date: LocalDate, lat: number, lon: number): SunPath {
  const { y, m, d, decl, eqTime } = geometry(date);
  const la = rad(lat);
  const highest = deg(Math.asin(Math.sin(la) * Math.sin(decl) + Math.cos(la) * Math.cos(decl)));
  const lowest = deg(Math.asin(Math.sin(la) * Math.sin(decl) - Math.cos(la) * Math.cos(decl)));
  const noonUtc = Date.UTC(y, m - 1, d) + Math.trunc((720 - 4 * lon - eqTime) * MINUTE);
  return { highest, lowest, noonMinute: Oslo.minuteOfDay(noonUtc) };
}

/** The scene's light phases, in the order the day passes through them. */
export type LightPhase = 'dawn' | 'sunrise' | 'day' | 'sunset' | 'dusk' | 'night';

/** When each phase peaks during the day (local minutes), and how dark the night gets. */
export interface DayLight {
  anchors: [LightPhase, number][];
  /** 0: the night stays at twilight (the sun never goes more than 6° below the horizon); 1: full darkness (18° or more). */
  nightDepth: number;
}

/** Sun below the horizon by more than this all night: proper darkness. Civil twilight ends at 6°, astronomical at 18°. */
const TWILIGHT = 6;
const DARK = 18;
/** The horizon used for sunrise and sunset, with refraction. */
const HORIZON = -0.833;
/** A sun that never climbs higher than this gives no proper daylight: midday looks like sunrise. */
const LOW_SUN = 3;

const wrap = (minute: number) => ((Math.round(minute) % 1440) + 1440) % 1440;

/**
 * The day's light, from sunrise and sunset (MET or calculated) and the sun's path. A normal day runs dawn, sunrise,
 * day, sunset, dusk, night; how dark the night gets follows how low the sun goes (light summer nights in the south of
 * Norway). A sun that barely clears the horizon (northern Norway in midwinter) gives a sunrise-like midday. With midnight sun the light swings between day and a low evening sun; in polar night between night and,
 * if the sun comes near the horizon at noon, a dawn-like twilight.
 */
export function dayLight(solar: SolarDay | null, path: SunPath): DayLight {
  const nightDepth = Math.min(1, Math.max(0, (-path.lowest - TWILIGHT) / (DARK - TWILIGHT)));
  const noon = path.noonMinute;
  if (path.lowest > HORIZON) return { anchors: [['day', wrap(noon)], ['sunset', wrap(noon + 720)]], nightDepth: 0 };
  if (path.highest < HORIZON) {
    return { anchors: [[path.highest > -TWILIGHT ? 'dawn' : 'night', wrap(noon)], ['night', wrap(noon + 720)]], nightDepth: 1 };
  }
  if (!solar) return { anchors: [['day', wrap(noon)], ['night', wrap(noon + 720)]], nightDepth };
  const r = solar.sunriseMinute;
  const z = solar.sunsetMinute;
  if (path.highest < LOW_SUN) {
    return { anchors: [['dawn', wrap(r - 30)], ['sunrise', wrap(noon)], ['dusk', wrap(z + 36)], ['night', wrap((z + 1440 + r) / 2)]], nightDepth };
  }
  return {
    anchors: [['dawn', wrap(r - 30)], ['sunrise', wrap(r + 7)], ['day', wrap((r + z) / 2)], ['sunset', wrap(z - 8)], ['dusk', wrap(z + 36)], ['night', wrap((z + 1440 + r) / 2)]],
    nightDepth,
  };
}
