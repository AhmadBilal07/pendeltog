import { describe, expect, it } from 'vitest';
import { appSettings, DEFAULT_SETTINGS, defaultWalk, isDimmed, plannerFor, sanitized, SettingsLimits } from '../src/core/settings.ts';
import { MINUTE } from '../src/core/time.ts';

/** Ported from SettingsTest.kt. */
describe('settings', () => {
  it('night dimming is off by default', () => {
    expect(DEFAULT_SETTINGS.dimEnabled).toBe(false);
    expect(isDimmed(appSettings(), 23 * 60 + 30)).toBe(false);
  });

  it('the dim window wraps midnight', () => {
    const s = appSettings({ dimEnabled: true });
    expect(isDimmed(s, 23 * 60 + 30)).toBe(true);
    expect(isDimmed(s, 2 * 60)).toBe(true);
    expect(isDimmed(s, 12 * 60)).toBe(false);
  });

  it('equal dim start and end never dims', () => {
    const s = appSettings({ dimStartMinute: 22 * 60, dimEndMinute: 22 * 60 });
    expect(isDimmed(s, 22 * 60)).toBe(false);
    expect(isDimmed(s, 3 * 60)).toBe(false);
  });

  it('the bad-weather extra (+4 min) applies in heavy snow and sleet only', () => {
    expect(defaultWalk(appSettings(), 'HEAVY_SNOW') / MINUTE).toBe(13);
    expect(defaultWalk(appSettings(), 'SLEET') / MINUTE).toBe(13);
    expect(defaultWalk(appSettings(), 'CLEAR') / MINUTE).toBe(9);
    expect(defaultWalk(appSettings(), 'LIGHT_SNOW') / MINUTE).toBe(9);
    // Set to 0, it changes nothing.
    expect(defaultWalk(appSettings({ badWeatherExtraMinutes: 0 }), 'HEAVY_SNOW') / MINUTE).toBe(9);
  });

  it('the extra is added to every track walk too', () => {
    const s = appSettings({ walkMinutes: 9, badWeatherExtraMinutes: 4, trackWalkMinutes: { '1': 10, '6': 7 } });
    expect(plannerFor(s, 'HEAVY_SNOW').trackWalk['1']! / MINUTE).toBe(14);
    expect(plannerFor(s, 'HEAVY_SNOW').trackWalk['6']! / MINUTE).toBe(11);
    expect(plannerFor(s, 'CLEAR').trackWalk['6']! / MINUTE).toBe(7);
  });

  it('sanitized clamps every numeric setting', () => {
    const wild = sanitized(appSettings({
      walkMinutes: 0, badWeatherExtraMinutes: 500, dimStartMinute: -5, dimEndMinute: 5000,
      maxFps: 1000, particleDensity: 7, refreshSeconds: 1, staleAfterMinutes: 0,
    }));
    expect(wild.walkMinutes).toBe(SettingsLimits.WALK_MINUTES.min);
    expect(wild.badWeatherExtraMinutes).toBe(SettingsLimits.EXTRA_MINUTES.max);
    expect(wild.dimStartMinute).toBe(0);
    expect(wild.dimEndMinute).toBe(SettingsLimits.MINUTE_OF_DAY.max);
    expect(wild.maxFps).toBe(SettingsLimits.FPS.max);
    expect(wild.particleDensity).toBe(SettingsLimits.DENSITY.max);
    expect(wild.refreshSeconds).toBe(SettingsLimits.REFRESH_SECONDS.min);
    expect(wild.staleAfterMinutes).toBe(SettingsLimits.STALE_MINUTES.min);
  });

  it('sanitized leaves valid settings alone', () => {
    expect(sanitized(DEFAULT_SETTINGS)).toEqual(DEFAULT_SETTINGS);
  });

  it('sanitized drops out-of-range track walks', () => {
    expect(sanitized(appSettings({ trackWalkMinutes: { '6': 7, '3': 0, '4': 999 } })).trackWalkMinutes).toEqual({ '6': 7 });
  });
});

describe('defaults', () => {
  it('no track walks are built in, so Reset leaves none', async () => {
    const { DEFAULT_SETTINGS } = await import('../src/core/settings.ts');
    expect(DEFAULT_SETTINGS.trackWalkMinutes).toEqual({});
  });
});

describe('dim defaults', () => {
  it('once switched on, dims from 11 PM until 5 AM', async () => {
    const { isDimmed, appSettings } = await import('../src/core/settings.ts');
    const s = appSettings({ dimEnabled: true });
    expect(isDimmed(s, 4 * 60 + 59)).toBe(true);
    expect(isDimmed(s, 5 * 60)).toBe(false);
  });
});
