import type { Instant } from './time.ts';

/**
 * Where the moon is and how much of it is lit, for the scene. Low-precision formulas (the moon's main
 * periodic terms, as in Meeus's "Astronomical Algorithms"): about a degree of position and a few hours of
 * phase, which is plenty for a picture.
 */
export interface MoonView {
  /** Degrees above the horizon (negative: set). */
  altitude: number;
  /** Degrees from south, positive towards the west (east is -90, west is +90). */
  azimuth: number;
  /** Age in the cycle, 0..1: 0 new, .25 first quarter, .5 full, .75 last quarter. */
  phase: number;
  /** Lit fraction of the disk, 0..1. */
  illumination: number;
  /** Where the sun is (same units), so the scene can turn the moon's lit side towards it. */
  sunAltitude: number;
  sunAzimuth: number;
}

const RAD = Math.PI / 180;
const J2000 = 2451545;
const OBLIQUITY = 23.4397 * RAD;
const SYNODIC_DAYS = 29.530588853;
/** A new moon: 2000-01-06 18:14 UTC (Julian day). */
const NEW_MOON_JD = 2451550.26;

const julianDay = (t: Instant) => t / 86_400_000 + 2440587.5;

/** Altitude and azimuth (radians; azimuth from south, westward) of a body at right ascension/declination. */
function horizontal(ra: number, dec: number, d: number, lat: number, lon: number): [number, number] {
  const H = (280.16 + 360.9856235 * d) * RAD + lon * RAD - ra;
  const phi = lat * RAD;
  const altitude = Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(H));
  const azimuth = Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(phi) - Math.tan(dec) * Math.cos(phi));
  return [altitude, azimuth];
}

/** The sun's right ascension and declination (radians), low precision. */
function sunEquatorial(d: number): [number, number] {
  const M = (357.5291 + 0.98560028 * d) * RAD;
  const C = (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 0.0003 * Math.sin(3 * M)) * RAD;
  const L = M + C + 102.9372 * RAD + Math.PI; // ecliptic longitude
  return [Math.atan2(Math.sin(L) * Math.cos(OBLIQUITY), Math.cos(L)), Math.asin(Math.sin(OBLIQUITY) * Math.sin(L))];
}

export function moonView(t: Instant, lat: number, lon: number): MoonView {
  const d = julianDay(t) - J2000;
  // Geocentric ecliptic coordinates.
  const L = (218.316 + 13.176396 * d) * RAD; // mean longitude
  const M = (134.963 + 13.064993 * d) * RAD; // mean anomaly
  const F = (93.272 + 13.22935 * d) * RAD; // mean distance from the ascending node
  const lng = L + 6.289 * RAD * Math.sin(M);
  const latEcl = 5.128 * RAD * Math.sin(F);
  // Equatorial coordinates.
  const ra = Math.atan2(Math.sin(lng) * Math.cos(OBLIQUITY) - Math.tan(latEcl) * Math.sin(OBLIQUITY), Math.cos(lng));
  const dec = Math.asin(Math.sin(latEcl) * Math.cos(OBLIQUITY) + Math.cos(latEcl) * Math.sin(OBLIQUITY) * Math.sin(lng));
  const [altitude, azimuth] = horizontal(ra, dec, d, lat, lon);
  const [sunRa, sunDec] = sunEquatorial(d);
  const [sunAltitude, sunAzimuth] = horizontal(sunRa, sunDec, d, lat, lon);

  const age = (((julianDay(t) - NEW_MOON_JD) / SYNODIC_DAYS) % 1 + 1) % 1;
  return {
    altitude: altitude / RAD,
    azimuth: azimuth / RAD,
    phase: age,
    illumination: (1 - Math.cos(2 * Math.PI * age)) / 2,
    sunAltitude: sunAltitude / RAD,
    sunAzimuth: sunAzimuth / RAD,
  };
}
