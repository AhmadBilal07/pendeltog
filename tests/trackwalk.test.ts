import { describe, expect, it } from 'vitest';
import { demoWeather } from '../src/core/demo.ts';
import { plan } from '../src/core/planner.ts';
import { appSettings, plannerFor } from '../src/core/settings.ts';
import { MINUTE, minutes } from '../src/core/time.ts';
import { buildDisplayState } from '../src/display/build.ts';
import { BOARD_CLOSED } from '../src/display/inputs.ts';
import { oslo, train } from './support.ts';

/** Ported from TrackWalkTest.kt (the DataStore track-walk codec test is gone: settings are stored as JSON). */
describe('walk per track', () => {
  const now = oslo(2026, 12, 8, 9, 12);
  const planner = plannerFor(appSettings({ trackWalkMinutes: { '6': 7 } }), null); // 9 min default, track 6 = 7 min

  it('track 6 is catchable with eight minutes left', () => {
    const p = plan([train('a', now + minutes(8), { track: '6' })], now, planner);
    expect(p.kind).toBe('CATCHABLE');
    expect(p.leaveMinutes).toBe(1);
    expect(p.primaryWalk).toBe(minutes(7));
  });

  it('the same timing on track 3 needs running, and well under the floor is skipped', () => {
    const later = train('b', now + minutes(20), { track: '3' });
    const run = plan([train('a', now + minutes(8), { track: '3' }), later], now, planner);
    expect(run.primary!.id).toBe('a');
    expect(run.mustRun).toBe(true);
    const p = plan([train('a', now + minutes(4), { track: '3' }), later], now, planner);
    expect(p.primary!.id).toBe('b');
    expect(p.skipReason).toBe('EARLIER_TOO_TIGHT');
  });

  it('an unannounced track uses the default walk', () => {
    expect(plan([train('a', now + minutes(8), { track: null })], now, planner).mustRun).toBe(true);
  });

  it('a track change away from 6 falls back to the default walk', () => {
    // The default 9-minute walk applies, so 8 minutes out must be run for.
    const d = train('a', now + minutes(8), { track: '3', scheduledTrack: '6' });
    expect(plan([d], now, planner).mustRun).toBe(true);
  });

  it('a bus never uses a track override', () => {
    expect(plan([train('a', now + minutes(8), { track: '6', bus: true })], now, planner).mustRun).toBe(true);
  });

  it('bad weather adds the same extra time to the track override', () => {
    const s = plannerFor(appSettings({ trackWalkMinutes: { '6': 7 } }), 'HEAVY_SNOW');
    expect(s.walk / MINUTE).toBe(13); // 9 + 4
    expect(s.trackWalk['6']! / MINUTE).toBe(11); // 7 + 4
  });

  it('the display uses the track walk for leave and board', () => {
    const deps = [train('a', now + minutes(10), { track: '6' }), train('b', now + minutes(30), { track: '6' })];
    const st = buildDisplayState({
      now, departures: { departures: deps, fetchedAt: now, demo: false }, departureError: null,
      weather: demoWeather(now), solar: null, place: { lat: 59.74, lon: 10.2045 }, settings: appSettings({ trackWalkMinutes: { '6': 7 } }), board: BOARD_CLOSED,
      originName: 'Drammen', destinationName: 'Oslo S', travelDirection: 'ltr', systemReducedMotion: false,
    });
    expect(st.card.leave).toBe('Leave in 3 min');
    expect(st.board.rows).toHaveLength(2); // the card's train, highlighted, then the next
    expect(st.board.rows[0]!.next).toBe(true);
    expect(st.board.rows[0]!.status).toBe('Leave by 9:15 AM');
    expect(st.board.rows[1]!.status).toBe('Leave by 9:35 AM');
  });
});
