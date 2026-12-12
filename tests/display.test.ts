import { describe, expect, it } from 'vitest';
import { demoDepartures, demoWeather } from '../src/core/demo.ts';
import type { Departure } from '../src/core/departure.ts';
import { appSettings, type AppSettings } from '../src/core/settings.ts';
import { solarDay } from '../src/core/solar.ts';
import { minutes, seconds, type Instant } from '../src/core/time.ts';
import { buildDisplayState } from '../src/display/build.ts';
import { BOARD_CLOSED, type BoardState } from '../src/display/inputs.ts';
import { oslo, train } from './support.ts';

const now = oslo(2026, 12, 8, 9, 12);

interface InputOptions {
  fetched?: Instant;
  error?: string | null;
  settings?: AppSettings;
  board?: BoardState;
  demo?: boolean;
  online?: boolean;
}

function state(deps: Departure[] | null, o: InputOptions = {}) {
  return buildDisplayState({
    now,
    departures: deps ? { departures: deps, fetchedAt: o.fetched ?? now, demo: o.demo ?? false } : null,
    departureError: o.error ?? null,
    weather: demoWeather(now),
    solar: null, place: { lat: 59.74, lon: 10.2045 },
    settings: o.settings ?? appSettings(),
    board: o.board ?? BOARD_CLOSED,
    originName: 'Drammen',
    destinationName: 'Oslo S',
    travelDirection: 'ltr',
    systemReducedMotion: false,
    online: o.online ?? true,
  });
}

/** Ported from DisplayStateBuilderTest.kt. */
describe('display state', () => {
  it('an hour or more before leaving, the card gives the time to leave', () => {
    // 9:12 now, a 9-minute walk: the 11:05 train means leaving at 10:56.
    const s = state([train('a', oslo(2026, 12, 8, 11, 5))]);
    expect(s.card.leave).toBe('Leave at 10:56 AM');
    const soon = state([train('b', oslo(2026, 12, 8, 10, 0))]); // leave at 9:51: 39 minutes
    expect(soon.card.leave).toBe('Leave in 39 min');
  });

  it('the brief example strings', () => {
    const s = state([train('a', oslo(2026, 12, 8, 9, 22), { expected: oslo(2026, 12, 8, 9, 26) })]);
    expect(s.clock).toEqual({ time: '9:12', period: 'AM' });
    expect(s.date).toBe('Tuesday 8 December');
    expect(s.card.label).toBe('Next to Oslo S');
    expect(s.card.time).toBe('9:22'); // the timetable time; the delay (+4 min) is shown beside it
    expect(s.card.period).toBe('AM');
    expect(s.card.info).toBe('R11');
    expect(s.card.delay).toBe('+4 min');
    expect(s.card.track).toBe('Track 3');
    expect(s.card.leave).toBe('Leave in 5 min');
    expect(s.board.progress).toBeCloseTo(0.25, 9);
    expect(s.card.leaveUrgent).toBe(false);
    expect(s.env.delayFlag).toBe(4);
    expect(s.board.featureTime).toBe('9:26 AM');
    expect(s.board.featureDetails).toBe('R11');
    expect(s.board.featureDelay).toBe('+4 min'); // shown in red
    expect(s.board.featureTrack).toBe('Track 3');
    // The walking-time label must never appear on the home display.
    expect(JSON.stringify(s)).not.toContain('min walk');
  });

  it('run, then too late, then may miss as the train gets closer', () => {
    // 9-minute walk on track 3: 8 minutes out can only be caught by running.
    const run = state([train('a', now + minutes(8))]);
    expect(run.card.leave).toBe('Run now');
    expect(run.card.leaveUrgent).toBe(true);
    // Plenty of time: the normal "Leave in" wording, never "Run".
    expect(state([train('a', now + minutes(13))]).card.leave).toBe('Leave in 4 min');
    // Under 6:30 the train stays on the card as "Too late now".
    const late = state([train('a', now + minutes(6))]);
    expect(late.card.leave).toBe('Too late now');
    expect(late.card.leaveUrgent).toBe(true);
    expect(late.board.featureLabel).toBe('Next departure · too late');
    expect(late.board.notices.some((n) => n.includes('too close to catch'))).toBe(true);
    // Under 5 minutes and nothing else to show: the usual "may miss".
    expect(state([train('a', now + minutes(4))]).card.leave).toBe('May miss train');
  });

  it('the next train takes over below five minutes', () => {
    const s = state([train('a', now + minutes(4)), train('b', now + minutes(25), { line: 'RE10' })]);
    expect(s.card.label).toBe('Next catchable to Oslo S');
    expect(s.card.info.endsWith('RE10')).toBe(true);
  });

  it('the train runs while a departure is due within thirty minutes', () => {
    expect(state([train('a', now + minutes(29))]).env.scene).toBe('running');
    expect(state(null).env.scene).toBe('running'); // no data yet: the scene stays alive
  });

  it('the train rests when no departure is due soon', () => {
    // After the last train of the day, and until 30 minutes before the first one.
    expect(state([]).env.scene).toBe('idle');
    expect(state([train('a', now + minutes(31))]).env.scene).toBe('idle');
  });

  it('the train stands parked when the next departure is cancelled', () => {
    const cancelledFirst = [train('a', now + minutes(10), { cancelled: true }), train('b', now + minutes(25))];
    expect(state(cancelledFirst).env.scene).toBe('cancelled');
    // A cancelled train that is not due within 30 minutes does not park anything.
    expect(state([train('a', now + minutes(45), { cancelled: true })]).env.scene).toBe('idle');
  });

  it('weather text from the forecast', () => {
    const s = state([]);
    expect(s.weather.temp).toBe('−5°');
    expect(s.weather.condition).toBe('Clear');
    expect(s.weather.kind).toBe('clear');
    expect(s.weather.detail.startsWith('Feels −')).toBe(true);
  });

  it('"leave now" is urgent', () => {
    const s = state([train('a', now + minutes(7), { track: '6' })], { settings: appSettings({ trackWalkMinutes: { '6': 7 } }) });
    expect(s.card.leave).toBe('Leave now');
    expect(s.card.leaveUrgent).toBe(true);
  });

  it('a missing track is never guessed', () => {
    expect(state([train('a', now + minutes(20), { track: null })]).card.track).toBe('Track —');
  });

  it('two-digit track and delay', () => {
    const sched = now + minutes(10);
    const s = state([train('a', sched, { expected: sched + minutes(27), track: '12' })]);
    expect(s.card.track).toBe('Track 12');
    expect(s.card.delay).toBe('+27 min');
    expect(s.env.delayFlag).toBe(27);
  });

  it('a cancelled first train labels the next catchable one', () => {
    const s = state(demoDepartures(now, 'CANCELLED_FIRST'));
    expect(s.card.label).toBe('Next catchable to Oslo S');
    expect(s.card.tags.some((t) => /^\d{1,2}:\d{2} [AP]M R11 cancelled$/.test(t.text))).toBe(true);
    expect(s.board.rows.some((r) => r.cancelled && r.status === 'Cancelled')).toBe(true);
    expect(s.board.notices.some((n) => n.includes('cancelled'))).toBe(true);
  });

  it('no feed shows "unavailable", never fixtures', () => {
    const s = state(null, { error: 'timeout' });
    expect(s.card.time).toBe('—');
    expect(s.card.info).toBe('Departures unavailable');
    expect(s.following).toEqual([]);
    expect(s.board.rows).toEqual([]);
  });

  it('stale data is labelled', () => {
    const s = state([train('a', now + minutes(20))], { fetched: now - minutes(10) });
    expect(s.card.tags.some((t) => /^Times from .* · may have changed$/.test(t.text))).toBe(true);
    expect(s.card.leave).toBe('No internet');
    expect(s.env.scene).toBe('stopped');
    expect(s.board.notices.some((n) => n.startsWith('Live updates unavailable'))).toBe(true);
  });

  it('the board lists the card\'s train (highlighted) and trains too late to catch', () => {
    const s = state([train('a', now + minutes(4)), train('b', now + minutes(8)), train('c', now + minutes(20))]);
    const byTime = s.board.rows.map((r) => [r.status, r.next]);
    expect(byTime[0]).toEqual(['Too late to catch', false]); // 4 min: under the run floor
    expect(byTime[1]).toEqual(['Run now', true]); // 8 min with a 9-minute walk: the card's train, only by running
    expect(s.board.rows.filter((r) => r.next)).toHaveLength(1);
  });

  it('later trains show when they leave, with the delay beside them; the board keeps the timetable time', () => {
    const late = train('b', oslo(2026, 12, 8, 9, 40), { expected: oslo(2026, 12, 8, 9, 43) });
    const s = state([train('a', now + minutes(20)), late]);
    expect(s.following[0]).toMatchObject({ time: '9:43', period: 'AM', delay: '(+3 min)' });
    expect(s.board.rows.find((r) => r.line === late.line && r.status.includes('late'))?.time).toBe('9:40 AM');
  });

  it('with no internet the times stay, the card says so and the train stops', () => {
    const s = state([train('a', now + minutes(20)), train('b', now + minutes(40))], { online: false });
    expect(s.card.time).not.toBe('—'); // the last known times still help as a timetable
    expect(s.card.leave).toBe('No internet');
    expect(s.card.leaveUrgent).toBe(true);
    expect(s.env.scene).toBe('stopped');
    expect(state([train('a', now + minutes(20))]).env.scene).toBe('running');
    expect(state([train('a', now + minutes(20))], { online: false }).followingEmpty).toBe('No internet');
    expect(state(null, { online: false }).card.leave).toBe('No internet');
  });

  it('says "No internet" only when the network is the cause; other failures are Entur\'s', () => {
    const old = { fetched: now - minutes(10) };
    expect(state([train('a', now + minutes(20))], { ...old, error: 'No connection' }).card.leave).toBe('No internet');
    const refused = state([train('a', now + minutes(20))], { ...old, error: 'Request refused (check the client name)' });
    expect(refused.card.leave).toBe('Entur unavailable');
    expect(refused.env.scene).toBe('stopped');
    expect(state(null, { error: 'Server error 503' }).card.leave).toBe('Entur unavailable');
    expect(state(null, { error: 'Server error 503', online: false }).card.leave).toBe('No internet');
    expect(state([train('a', now + minutes(20))], { ...old, error: 'Server error 503' }).followingEmpty).toBe('Entur unavailable');
  });

  it('demo data is labelled', () => {
    const s = state(demoDepartures(now), { demo: true });
    expect(s.card.tags[0]!.text).toBe('Demo data');
    expect(s.board.footer).toBe('Demo data · not live');
  });

  it('may miss, and none', () => {
    const miss = state([train('a', now + minutes(3))]);
    expect(miss.card.leave).toBe('May miss train');
    expect(miss.card.leaveUrgent).toBe(true);
    const none = state([]);
    expect(none.card.info).toBe('No upcoming trains');
    expect(none.card.time).toBe('—');
  });

  it('a bus uses the bus art and no track', () => {
    const s = state(demoDepartures(now, 'BUS'));
    expect(s.card.track).toBe('Bus replacement');
    expect(s.env.vehicle).toBe('bus');
    expect(s.env.delayFlag).toBe(0);
    expect(s.card.leave).toContain(' in ~');
  });

  it('an uncertain departure shows an approximate leave time', () => {
    const s = state(demoDepartures(now, 'UNCERTAIN'));
    expect(s.card.leave).toContain('~');
    expect(s.card.tags.some((t) => t.text === 'Estimate uncertain')).toBe(true);
  });

  it('a track change just shows the new track, with no tag, notice or status', () => {
    // The card shows the new track but no tag; the detailed schedule has no notice either.
    const s = state(demoDepartures(now, 'TRACK_CHANGED'));
    expect(s.card.track).toBe('Track 4');
    expect(s.card.tags.some((t) => t.text.startsWith('Track changed'))).toBe(false);
    expect(s.board.notices.some((n) => n.includes('departs from track'))).toBe(false);
    // On the board the track column has the new track; the status says nothing about the change.
    const deps = [train('a', now + minutes(20)), train('b', now + minutes(30), { track: '4', scheduledTrack: '3' })];
    const row = state(deps).board.rows[1]!; // row 0 is the card's train
    expect(row.track).toBe('4');
    expect(row.status).not.toBe('Track changed');
  });

  it('board timer', () => {
    const s = state([], { board: { open: true, closesAt: now + 12_400 } });
    expect(s.board.open).toBe(true);
    expect(s.board.timerLabel).toBe('Closes in 13 s');
  });

  it('length is unknown by default and short only from data', () => {
    expect(state([train('a', now + minutes(20))]).env.trainLength).toBe('unknown');
    expect(state([{ ...train('a', now + minutes(20)), length: 'SHORT' }]).env.trainLength).toBe('short');
    // No "Short train" text anywhere.
    expect(JSON.stringify(state(demoDepartures(now)))).not.toContain('Short train');
  });

  it('the light follows the sun even without sunrise times', () => {
    expect(state([]).light.anchors.map(([p]) => p)).toEqual(['day', 'night']);
    expect(state([]).light.nightDepth).toBe(1);
  });

  it('the destination name comes from the route', () => {
    const s = buildDisplayState({
      now, departures: { departures: [train('a', now + minutes(20))], fetchedAt: now, demo: false }, departureError: null,
      weather: null, solar: null, place: { lat: 59.74, lon: 10.2045 }, settings: appSettings(), board: BOARD_CLOSED, originName: 'Asker', destinationName: 'Lillestrøm', travelDirection: 'ltr', systemReducedMotion: false,
    });
    expect(s.card.label).toBe('Next to Lillestrøm');
    expect(s.board.title).toBe('Asker → Lillestrøm');
  });
});

/** Ported from DisplayStateJsonTest.kt: the state is the contract with src/scene/bridge.js, so these names must not drift. */
describe('display state contract with the scene', () => {
  const full = () => buildDisplayState({
    now, departures: { departures: demoDepartures(now), fetchedAt: now, demo: false }, departureError: null,
    weather: demoWeather(now), solar: solarDay('2026-12-08', 59.74, 10.2045), place: { lat: 59.74, lon: 10.2045 }, settings: appSettings(),
    board: { open: true, closesAt: now + seconds(12) }, originName: 'Drammen', destinationName: 'Oslo S', travelDirection: 'rtl', systemReducedMotion: false,
  });

  it('top-level and nested keys match the bridge', () => {
    const s = full();
    expect(new Set(Object.keys(s))).toEqual(new Set(['lightMinute', 'monthFraction', 'light', 'moon', 'date', 'clock', 'weather', 'card', 'following', 'followingEmpty', 'board', 'env']));
    expect(Object.keys(s.light).sort()).toEqual(['anchors', 'nightDepth']);
    expect(s.light.anchors.map(([p]) => p)).toEqual(['dawn', 'sunrise', 'day', 'sunset', 'dusk', 'night']);
    expect(Object.keys(s.clock).sort()).toEqual(['period', 'time']);
    expect(Object.keys(s.weather).sort()).toEqual(['condition', 'detail', 'kind', 'temp']);
    expect(Object.keys(s.card)).toEqual(expect.arrayContaining(['label', 'time', 'period', 'info', 'track', 'leave', 'leaveUrgent', 'a11y', 'tags']));
    expect(new Set(Object.keys(s.board))).toEqual(new Set(['open', 'title', 'timerLabel', 'timerFraction', 'featureLabel', 'featureTime', 'featureDetails', 'featureDelay', 'featureTrack',
      'featureLeave', 'featureLeaveUrgent', 'progress', 'footer', 'rowsEmpty', 'notices', 'rows']));
    expect(new Set(Object.keys(s.env))).toEqual(new Set(['dim', 'motion', 'fps', 'density', 'trainLength', 'vehicle', 'scene', 'delayFlag', 'direction', 'shift']));
  });

  it('rows, tags and following use the bridge field names', () => {
    const s = full();
    expect(Object.keys(s.following[0]!).sort()).toEqual(['delay', 'line', 'period', 'right', 'time']);
    expect(new Set(Object.keys(s.board.rows[0]!))).toEqual(new Set(['time', 'line', 'dest', 'status', 'statusClass', 'track', 'cancelled', 'next']));
    expect(s.env.shift).toHaveLength(2);
  });

  it('enums are sent as their page values', () => {
    const env = full().env;
    expect(env.motion).toBe('full');
    expect(env.vehicle).toBe('train');
    expect(env.trainLength).toBe('short');
    expect(env.direction).toBe('rtl');
  });
});
