import { describe, expect, it } from 'vitest';
import { currentForecast, degrees, weatherKind, windChill } from '../src/core/weather.ts';
import { parseForecast, parseSun } from '../src/data/met.ts';
import { solarSourceLabel } from '../src/core/solar.ts';

/** Ported from WeatherMappingTest.kt and MetParserTest.kt. */
describe('weather mapping', () => {
  it('symbol mapping', () => {
    expect(weatherKind('clearsky_night', null, null)).toBe('CLEAR');
    expect(weatherKind('fair_day', null, null)).toBe('PARTLY');
    expect(weatherKind('cloudy', null, null)).toBe('CLOUDY');
    expect(weatherKind('fog', null, null)).toBe('FOG');
    expect(weatherKind('lightsnow', null, 0.3)).toBe('LIGHT_SNOW');
    expect(weatherKind('snow', null, 2.0)).toBe('HEAVY_SNOW');
    expect(weatherKind('heavysnowshowers_day', null, null)).toBe('HEAVY_SNOW');
    expect(weatherKind('lightsleetshowers_day', null, null)).toBe('SLEET');
    expect(weatherKind('rainandthunder', null, null)).toBe('THUNDER');
    expect(weatherKind('rainshowers_day', null, null)).toBe('SHOWERS');
    expect(weatherKind('heavyrain', null, null)).toBe('RAIN');
    expect(weatherKind(null, 95.0, null)).toBe('CLOUDY');
  });

  it('degrees and wind chill', () => {
    expect(degrees(-4.6)).toBe('−5°');
    expect(degrees(4.4)).toBe('4°') // no plus sign;
    expect(degrees(-0.4)).toBe('0°');
    expect(windChill(15, 5)).toBeNull();
    expect(windChill(-5, 0.5)).toBeNull();
    const wc = windChill(-5, 5)!;
    expect(wc).toBeLessThan(-9);
    expect(wc).toBeGreaterThan(-13);
  });
});

describe('MET parsing', () => {
  it('compact forecast', () => {
    const json = {
      type: 'Feature',
      properties: {
        meta: { updated_at: '2026-12-08T08:30:00Z', units: {} },
        timeseries: [
          { time: '2026-12-08T08:00:00Z', data: {
            instant: { details: { air_temperature: -5.2, wind_speed: 1.4, cloud_area_fraction: 3.1 } },
            next_1_hours: { summary: { symbol_code: 'clearsky_day' }, details: { precipitation_amount: 0.0 } } } },
          { time: '2026-12-08T09:00:00Z', data: {
            instant: { details: { air_temperature: -4.0, wind_speed: 2.0 } },
            next_6_hours: { summary: { symbol_code: 'lightsnow' } } } },
        ],
      },
    };
    const feed = parseForecast(json, Date.parse('2026-12-08T08:31:00Z'), null, null);
    expect(feed.steps).toHaveLength(2);
    expect(feed.updatedAt).toBe(Date.parse('2026-12-08T08:30:00Z'));
    expect(currentForecast(feed, Date.parse('2026-12-08T08:40:00Z'))!.symbolCode).toBe('clearsky_day');
    expect(feed.steps[1]!.symbolCode).toBe('lightsnow');
    expect(currentForecast(feed, Date.parse('2026-12-08T14:00:00Z'))).toBeNull();
  });

  const sun = { properties: { sunrise: { time: '2026-12-08T09:10+01:00' }, sunset: { time: '2026-12-08T15:15+01:00' } } };

  it('sunrise', () => {
    const day = parseSun(sun, '2026-12-08')!;
    expect(day.sunriseMinute).toBeCloseTo(550, 2);
    expect(day.sunsetMinute).toBeCloseTo(915, 2);
  });

  it('sunrise is tagged as MET data', () => {
    const day = parseSun(sun, '2026-12-08')!;
    expect(day.source).toBe('MET');
    expect(solarSourceLabel(day.source)).toBe('MET Norway');
  });
});
