import { describe, expect, it } from 'vitest';
import { monthFraction } from '../src/core/season.ts';
import { dayLight, solarDay, sunPath } from '../src/core/solar.ts';
import { Countdown, Oslo, seconds } from '../src/core/time.ts';
import { oslo } from './support.ts';

/** Ported from TimeSeasonSolarTest.kt. */
describe('time, season and sun', () => {
  it('12-hour clock', () => {
    expect(Oslo.time12(oslo(2026, 12, 8, 0, 0))).toBe('12:00 AM');
    expect(Oslo.time12(oslo(2026, 12, 8, 12, 30))).toBe('12:30 PM');
    expect(Oslo.time12(oslo(2026, 12, 8, 9, 5))).toBe('9:05 AM');
    expect(Oslo.time12(oslo(2026, 12, 8, 23, 59))).toBe('11:59 PM');
    expect(Oslo.clockParts(oslo(2026, 12, 8, 9, 12))).toEqual(['9:12', 'AM']);
  });

  it('24-hour clock', () => {
    Oslo.hour24 = true;
    try {
      expect(Oslo.time12(oslo(2026, 12, 8, 0, 0))).toBe('00:00');
      expect(Oslo.time12(oslo(2026, 12, 8, 9, 5))).toBe('09:05');
      expect(Oslo.time12(oslo(2026, 12, 8, 21, 59))).toBe('21:59');
      expect(Oslo.clockParts(oslo(2026, 12, 8, 21, 12))).toEqual(['21:12', '']);
      expect(Oslo.minuteLabel(7 * 60 + 5.2)).toBe('07:05');
      expect(Oslo.minuteLabel(1440)).toBe('00:00');
    } finally {
      Oslo.hour24 = false;
    }
  });

  it('date line', () => {
    expect(Oslo.dateLine(oslo(2026, 12, 8, 9, 12))).toBe('Tuesday 8 December');
    expect(Oslo.dateLine(oslo(2028, 2, 29, 8, 0))).toBe('Tuesday 29 February'); // leap day
    expect(Oslo.dateLine(oslo(2026, 12, 8, 23, 59) + seconds(60))).toBe('Wednesday 9 December');
  });

  it('uses the Oslo zone independent of the device', () => {
    const device = process.env.TZ;
    process.env.TZ = 'Asia/Tokyo';
    try {
      // 08:12 UTC in winter is 09:12 in Oslo (CET); 07:12 UTC in summer is 09:12 in Oslo (CEST).
      expect(Oslo.time12(Date.parse('2026-12-08T08:12:00Z'))).toBe('9:12 AM');
      expect(Oslo.time12(Date.parse('2026-06-08T07:12:00Z'))).toBe('9:12 AM');
    } finally {
      if (device === undefined) delete process.env.TZ;
      else process.env.TZ = device;
    }
  });

  it('minute of day is wall-clock minutes, even on DST days', () => {
    expect(Oslo.minuteOfDay(oslo(2026, 3, 29, 3, 5))).toBeCloseTo(3 * 60 + 5, 9); // after spring-forward
    expect(Oslo.minuteOfDay(Date.parse('2026-10-25T01:30:00Z'))).toBeCloseTo(2 * 60 + 30, 9); // the second 02:30
    expect(Oslo.minuteLabel(7 * 60 + 5.2)).toBe('7:05 AM');
    expect(Oslo.minuteLabel(1440)).toBe('12:00 AM');
  });

  it('sun times are wall-clock minutes on DST days', () => {
    // Spring-forward day: sunrise is around 06:55 CEST. Elapsed-time maths would give about 355.
    const spring = solarDay('2026-03-29', 59.74, 10.2045)!;
    expect(spring.sunriseMinute).toBeGreaterThanOrEqual(390);
    expect(spring.sunriseMinute).toBeLessThanOrEqual(450);
    // Fall-back day: sunrise is around 07:35 CET. Elapsed-time maths would give about 520.
    const fall = solarDay('2026-10-25', 59.74, 10.2045)!;
    expect(fall.sunriseMinute).toBeGreaterThanOrEqual(430);
    expect(fall.sunriseMinute).toBeLessThanOrEqual(490);
  });

  it('DST spring-forward countdown uses the real duration', () => {
    // 2026-03-29 02:00 CET -> 03:00 CEST. 01:55 local to 03:05 local is 10 real minutes.
    const before = oslo(2026, 3, 29, 1, 55);
    const after = oslo(2026, 3, 29, 3, 5);
    expect(Countdown.ceilMinutes(after - before)).toBe(10);
    expect(Oslo.time12(after)).toBe('3:05 AM');
  });

  it('DST fall-back', () => {
    // 2026-10-25 03:00 CEST -> 02:00 CET; the hour 02:xx happens twice.
    const first = Date.parse('2026-10-25T00:30:00Z'); // 02:30 CEST
    const second = Date.parse('2026-10-25T01:30:00Z'); // 02:30 CET
    expect(Oslo.time12(first)).toBe(Oslo.time12(second));
    expect(Countdown.ceilMinutes(second - first)).toBe(60);
  });

  it('local times in the DST gap and overlap resolve like java.time', () => {
    expect(oslo(2026, 3, 29, 2, 30)).toBe(Date.parse('2026-03-29T01:30:00Z')); // gap: moved forward to 03:30 CEST
    expect(oslo(2026, 10, 25, 2, 30)).toBe(Date.parse('2026-10-25T00:30:00Z')); // overlap: the earlier (CEST) one
  });

  it('countdown rounding', () => {
    expect(Countdown.ceilMinutes(seconds(13 * 60 + 1))).toBe(14);
    expect(Countdown.ceilMinutes(seconds(-30))).toBe(0);
    expect(Countdown.floorMinutes(seconds(5 * 60 + 59))).toBe(5);
    expect(Countdown.floorMinutes(seconds(-30))).toBe(-1);
  });

  it('the season is continuous across the year and months', () => {
    expect(monthFraction(oslo(2027, 1, 1, 0, 0))).toBeCloseTo(0, 6);
    const endOfYear = monthFraction(oslo(2026, 12, 31, 23, 59));
    expect(endOfYear).toBeGreaterThan(11.99);
    expect(endOfYear).toBeLessThan(12);
    // Midnight between months moves by less than one day's share.
    expect(Math.abs(monthFraction(oslo(2026, 5, 1, 0, 0)) - monthFraction(oslo(2026, 4, 30, 23, 59)))).toBeLessThan(0.001);
    const leap = monthFraction(oslo(2028, 2, 29, 12, 0));
    expect(leap).toBeGreaterThan(1.98);
    expect(leap).toBeLessThan(2);
  });

  it('Drammen sunrise and sunset in winter and summer', () => {
    const dec = solarDay('2026-12-08', 59.74, 10.2045)!;
    // Oslo on 8 Dec: about 09:07 / 15:13. Drammen is slightly west and south.
    expect(Math.abs(dec.sunriseMinute - (9 * 60 + 9))).toBeLessThanOrEqual(8);
    expect(Math.abs(dec.sunsetMinute - (15 * 60 + 16))).toBeLessThanOrEqual(8);
    const jun = solarDay('2026-06-21', 59.74, 10.2045)!;
    // Summer time (CEST): about 03:59 / 22:39.
    expect(Math.abs(jun.sunriseMinute - 4 * 60)).toBeLessThanOrEqual(10);
    expect(Math.abs(jun.sunsetMinute - (22 * 60 + 40))).toBeLessThanOrEqual(10);
  });

  it('the MET Sunrise offset follows daylight saving', () => {
    expect(Oslo.offsetId('2026-12-08')).toBe('+01:00');
    expect(Oslo.offsetId('2026-06-21')).toBe('+02:00');
  });
});

describe('light through the day and night', () => {
  const drammen = { lat: 59.74, lon: 10.2045 };
  const day = (date: string, lat: number, lon: number) => dayLight(solarDay(date, lat, lon), sunPath(date, lat, lon));

  it('a Drammen midsummer night stays at twilight, a winter night is fully dark', () => {
    const june = sunPath('2027-06-21', drammen.lat, drammen.lon);
    expect(june.lowest).toBeCloseTo(-6.8, 0); // the sun barely dips below civil twilight
    expect(day('2027-06-21', drammen.lat, drammen.lon).nightDepth).toBeLessThan(0.1);
    expect(day('2026-12-11', drammen.lat, drammen.lon).nightDepth).toBe(1);
    // Spring nights get darker step by step.
    const may = day('2027-05-15', drammen.lat, drammen.lon).nightDepth;
    expect(may).toBeGreaterThan(0.2);
    expect(may).toBeLessThan(0.8);
  });

  it('a normal day has all six phases in order, at the sunrise and sunset times', () => {
    const l = day('2026-12-11', drammen.lat, drammen.lon);
    const sun = solarDay('2026-12-11', drammen.lat, drammen.lon)!;
    expect(l.anchors.map(([p]) => p)).toEqual(['dawn', 'sunrise', 'day', 'sunset', 'dusk', 'night']);
    expect(l.anchors[1]![1]).toBe(Math.round(sun.sunriseMinute + 7));
    expect(l.anchors[3]![1]).toBe(Math.round(sun.sunsetMinute - 8));
  });

  it('midnight sun swings between day and a low evening sun; polar night between night and twilight', () => {
    // Tromsø.
    const summer = day('2027-06-21', 69.65, 18.96);
    expect(summer.anchors.map(([p]) => p)).toEqual(['day', 'sunset']);
    expect(summer.nightDepth).toBe(0);
    const noon = sunPath('2027-06-21', 69.65, 18.96).noonMinute;
    expect(Math.abs(noon - (12 * 60 + 46))).toBeLessThan(3); // solar noon in Tromsø is about 12:46 summer time
    const winter = day('2026-12-21', 69.65, 18.96);
    expect(winter.anchors.map(([p]) => p)).toEqual(['dawn', 'night']); // the sun comes within 6° at noon
    // Bodø, 21 December: the sun just clears the horizon, so midday looks like sunrise, not daylight.
    expect(day('2026-12-21', 67.2815, 14.3955).anchors.map(([p]) => p)).toEqual(['dawn', 'sunrise', 'dusk', 'night']);
    // Svalbard: dark even at noon.
    expect(day('2026-12-21', 78.22, 15.65).anchors.map(([p]) => p)).toEqual(['night', 'night']);
  });
});
