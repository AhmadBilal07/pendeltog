import { describe, expect, it } from 'vitest';
import { cycleWeather, DEMO_CYCLE, demoDepartures, demoWeather, parseDemoScenario, parseDemoWeather, TOUR_STEP, tourStep, WEATHER_CYCLE } from '../src/core/demo.ts';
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

describe('&weather=cycle', () => {
  it('goes through every kind of weather in a day, clear at night and at noon', () => {
    expect(parseDemoWeather('cycle')).toBe(WEATHER_CYCLE);
    const seen = new Set(Array.from({ length: 24 * 60 }, (_, m) => cycleWeather(m)));
    expect(seen.size).toBe(10);
    expect(cycleWeather(60)).toBe('CLEAR');
    expect(cycleWeather(12 * 60)).toBe('CLEAR');
    expect(cycleWeather(23 * 60)).toBe('CLEAR');
  });
});

describe('?demo=cycle', () => {
  it('moves to the next situation and weather every five minutes, and reaches them all', () => {
    expect(parseDemoScenario('cycle')).toBe(DEMO_CYCLE);
    const a = tourStep(10 * TOUR_STEP), b = tourStep(11 * TOUR_STEP - 1), c = tourStep(11 * TOUR_STEP);
    expect(b).toEqual(a);
    expect(c.scenario).not.toBe(a.scenario);
    expect(c.weather).not.toBe(a.weather);
    const steps = Array.from({ length: 40 }, (_, i) => tourStep(i * TOUR_STEP));
    expect(new Set(steps.map((s) => s.scenario)).size).toBe(9);
    expect(new Set(steps.map((s) => s.weather)).size).toBe(10);
  });
});

describe('?demo=overtaken', () => {
  it('a late train that now leaves after the next one: the on-time train comes first', async () => {
    const { plan } = await import('../src/core/planner.ts');
    const { DEFAULT_SETTINGS, plannerFor } = await import('../src/core/settings.ts');
    expect(parseDemoScenario('overtaken')).toBe('OVERTAKEN');
    const now = Date.UTC(2026, 11, 8, 8, 12);
    const p = plan(demoDepartures(now, 'OVERTAKEN'), now, plannerFor(DEFAULT_SETTINGS, null));
    expect(p.primary!.line).toBe('RE10'); // on time at +25
    expect(p.following[0]!.line).toBe('R11'); // scheduled +14, now +34
  });
});
