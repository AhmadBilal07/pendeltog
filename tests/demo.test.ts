import { describe, expect, it } from 'vitest';
import { demoWeather, parseDemoScenario, parseDemoWeather } from '../src/core/demo.ts';
import { weatherKind } from '../src/core/weather.ts';

describe('?demo=<scenario>', () => {
  it('maps link names to scenarios', () => {
    expect(parseDemoScenario('cancelled')).toBe('CANCELLED_FIRST');
    expect(parseDemoScenario('too-tight')).toBe('TOO_TIGHT');
    expect(parseDemoScenario('BUS')).toBe('BUS');
    expect(parseDemoScenario('')).toBeNull(); // plain ?demo
    expect(parseDemoScenario('nonsense')).toBeNull();
  });
});

describe('&weather=<kind>', () => {
  it('maps link names to weather, and each sample reads back as that weather', () => {
    expect(parseDemoWeather('heavy-snow')).toBe('HEAVY_SNOW');
    expect(parseDemoWeather('snow')).toBe('LIGHT_SNOW');
    expect(parseDemoWeather('nonsense')).toBeNull();
    for (const k of ['CLEAR', 'PARTLY', 'CLOUDY', 'FOG', 'LIGHT_SNOW', 'HEAVY_SNOW', 'RAIN', 'SLEET', 'THUNDER', 'SHOWERS'] as const) {
      const s = demoWeather(0, k).steps[0]!;
      expect(weatherKind(s.symbolCode, s.cloudAreaFraction, s.precipitationNextHourMm)).toBe(k);
    }
  });
});
