import { describe, expect, it } from 'vitest';
import { moonView } from '../src/core/moon.ts';

const DRAMMEN = { lat: 59.74, lon: 10.2045 };
const at = (iso: string) => moonView(Date.parse(iso), DRAMMEN.lat, DRAMMEN.lon);

/** New for the web version: the scene's moon follows the real one. */
describe('moon', () => {
  it('is new at the 8 April 2024 solar eclipse, setting with the sun in the west', () => {
    const m = at('2024-04-08T18:21:00Z');
    expect(Math.min(m.phase, 1 - m.phase)).toBeLessThan(0.02);
    expect(m.illumination).toBeLessThan(0.01);
    expect(Math.abs(m.altitude)).toBeLessThan(3); // on the horizon at sunset
    expect(m.azimuth).toBeGreaterThan(80); // west-north-west
  });

  it('is full on 23 April 2024, in the southern sky around 1:50 at night', () => {
    const m = at('2024-04-23T23:49:00Z');
    expect(m.phase).toBeCloseTo(0.5, 1);
    expect(m.illumination).toBeGreaterThan(0.99);
    expect(m.altitude).toBeGreaterThan(5);
    expect(Math.abs(m.azimuth)).toBeLessThan(25);
  });

  it('waxes, then wanes, through a cycle', () => {
    const quarter = at('2024-04-15T19:13:00Z'); // first quarter
    expect(quarter.phase).toBeGreaterThan(0.2);
    expect(quarter.phase).toBeLessThan(0.3);
    expect(quarter.illumination).toBeGreaterThan(0.4); // the mean cycle is within about half a day
    expect(quarter.illumination).toBeLessThan(0.6);
    const last = at('2024-05-01T11:27:00Z'); // last quarter
    expect(last.phase).toBeGreaterThan(0.7);
    expect(last.phase).toBeLessThan(0.8);
  });

  it('knows where the sun is: low in the south at a December noon, set at night', () => {
    const noon = at('2026-12-21T11:15:00Z'); // solar noon in Drammen is about 12:15 local
    expect(noon.sunAltitude).toBeGreaterThan(5);
    expect(noon.sunAltitude).toBeLessThan(8); // 90 - 59.74 - 23.44 = 6.8 degrees
    expect(Math.abs(noon.sunAzimuth)).toBeLessThan(5);
    expect(at('2026-12-21T22:00:00Z').sunAltitude).toBeLessThan(-30);
  });

  it('rises in the east and sets in the west', () => {
    // Full moon night: east in the evening, west in the morning.
    expect(at('2024-04-23T19:00:00Z').azimuth).toBeLessThan(-45); // just risen, east-south-east
    expect(at('2024-04-24T05:00:00Z').azimuth).toBeGreaterThan(45);
  });
});
