import { describe, expect, it } from 'vitest';
import { delayMinutes } from '../src/core/departure.ts';
import { BOARD_ROWS, plan, plannerSettings } from '../src/core/planner.ts';
import { minutes, seconds } from '../src/core/time.ts';
import { oslo, train } from './support.ts';

/** Ported from DeparturePlannerTest.kt. */
describe('departure planner', () => {
  const walk9 = plannerSettings({ walk: minutes(9) });
  const now = oslo(2026, 12, 8, 9, 12);

  it('brief reference fixture', () => {
    const d = train('a', oslo(2026, 12, 8, 9, 22), { expected: oslo(2026, 12, 8, 9, 26) });
    const p = plan([d], now, walk9);
    expect(p.kind).toBe('CATCHABLE');
    expect(p.departureMinutes).toBe(14);
    expect(p.leaveMinutes).toBe(5);
    expect(delayMinutes(p.primary!)).toBe(4);
    expect(p.primary!.status).toBe('DELAYED');
    expect(p.skipReason).toBeNull();
  });

  it('exactly the walking time is catchable and "leave now"', () => {
    const p = plan([train('a', now + minutes(9), { track: '6' })], now, walk9);
    expect(p.kind).toBe('CATCHABLE');
    expect(p.leaveMinutes).toBe(0);
    expect(p.departureMinutes).toBe(9);
  });

  it('under the run floor skips to the next catchable train', () => {
    // 4 minutes away: under the 5-minute mark, so it is dropped and the next train is shown.
    const tight = train('a', now + minutes(4));
    const next = train('b', now + minutes(20));
    const p = plan([next, tight], now, walk9);
    expect(p.primary!.id).toBe('b');
    expect(p.skipReason).toBe('EARLIER_TOO_TIGHT');
    expect(p.skipped!.id).toBe('a');
    expect(p.board.map((d) => d.id)).toEqual(['a']);
  });

  it('a cancelled first service is skipped and kept on the board', () => {
    const c = train('a', now + minutes(14), { expected: null, cancelled: true });
    const n = train('b', now + minutes(25));
    const p = plan([c, n], now, walk9);
    expect(p.primary!.id).toBe('b');
    expect(p.skipReason).toBe('EARLIER_CANCELLED');
    expect(p.board.some((d) => d.cancelled)).toBe(true);
    expect(p.following.every((d) => !d.cancelled)).toBe(true);
  });

  it('no trains', () => {
    const p = plan([], now, walk9);
    expect(p.kind).toBe('NONE');
    expect(p.primary).toBeNull();
  });

  it('nothing catchable shows the next one with "may miss"', () => {
    const p = plan([train('a', now + minutes(4))], now, walk9);
    expect(p.kind).toBe('MAY_MISS');
    expect(p.leaveMinutes).toBe(-5);
    expect(p.departureMinutes).toBe(4);
  });

  it('departed trains are ignored', () => {
    expect(plan([train('a', now - seconds(30))], now, walk9).kind).toBe('NONE');
  });

  it('scheduled-only falls back to the planned time', () => {
    const p = plan([train('a', now + minutes(15), { expected: null })], now, walk9);
    expect(p.primary!.status).toBe('SCHEDULED_ONLY');
    expect(p.departureMinutes).toBe(15);
    expect(delayMinutes(p.primary!)).toBe(0);
  });

  it('delay changes are reflected from the timestamps', () => {
    const sched = now + minutes(15);
    const up = plan([train('a', sched, { expected: sched + seconds(7 * 60 + 40) })], now, walk9);
    expect(delayMinutes(up.primary!)).toBe(7);
    expect(up.departureMinutes).toBe(23); // 22:40 -> ceil 23
    expect(up.leaveMinutes).toBe(13); // 13:40 -> floor 13
    const down = plan([train('a', sched, { expected: sched + seconds(50) })], now, walk9);
    expect(delayMinutes(down.primary!)).toBe(0);
    expect(down.primary!.status).toBe('ON_TIME');
  });

  it('the same departure time is stable and both are shown', () => {
    const t = now + minutes(20);
    const a = train('a', t, { line: 'R12' });
    const b = train('b', t, { line: 'RE10' });
    const first = train('c', now + minutes(12), { track: '6' });
    const p = plan([b, a, first], now, walk9);
    expect(p.primary!.id).toBe('c');
    expect(p.following.map((d) => d.id)).toEqual(['a', 'b']);
  });

  it('after midnight', () => {
    const late = oslo(2026, 12, 8, 23, 55);
    const p = plan([train('a', oslo(2026, 12, 9, 0, 10))], late, walk9);
    expect(p.departureMinutes).toBe(15);
    expect(p.leaveMinutes).toBe(6);
  });

  it('airport express is excluded by default and can be opted in', () => {
    const fly = train('f', now + minutes(12), { line: 'FLY1', track: '6', airport: true });
    const r = train('r', now + minutes(30));
    expect(plan([fly, r], now, walk9).primary!.id).toBe('r');
    expect(plan([fly, r], now, { ...walk9, includeAirportExpress: true }).primary!.id).toBe('f');
  });

  it('the buffer is added to the walk', () => {
    const withBuffer = { ...walk9, buffer: minutes(2) };
    // 9 + 2 = 11 minutes to walk: a train 10 minutes out can only be run for.
    const d = plan([train('a', now + minutes(10))], now, withBuffer);
    expect(d.kind).toBe('CATCHABLE');
    expect(d.mustRun).toBe(true);
    expect(plan([train('a', now + minutes(12))], now, withBuffer).mustRun).toBe(false);
  });

  it('duplicate ids collapse', () => {
    const d = train('a', now + minutes(15));
    const p = plan([d, d], now, walk9);
    expect(p.following).toEqual([]);
    expect(p.board).toEqual([]);
  });

  it('the board holds at most BOARD_ROWS others', () => {
    const list = Array.from({ length: BOARD_ROWS + 5 }, (_, i) => train(`t${i + 1}`, now + minutes(10 + (i + 1) * 5)));
    const p = plan(list, now, walk9);
    expect(p.board).toHaveLength(BOARD_ROWS);
    expect(p.following).toHaveLength(3);
  });

  it('a train closer than the walk is catchable only by running', () => {
    const eight = plan([train('a', now + minutes(8))], now, walk9);
    expect(eight.kind).toBe('CATCHABLE');
    expect(eight.mustRun).toBe(true);
    const ten = plan([train('a', now + minutes(10))], now, walk9);
    expect(ten.kind).toBe('CATCHABLE');
    expect(ten.mustRun).toBe(false);
  });

  it('the run floor is six and a half minutes', () => {
    const at = (s: number) => plan([train('a', now + seconds(s))], now, walk9);
    expect(at(6 * 60 + 30).kind).toBe('CATCHABLE'); // exactly 6:30 can still be run for
    expect(at(6 * 60 + 30).mustRun).toBe(true);
    expect(at(6 * 60 + 29).kind).toBe('TOO_LATE'); // a second less is too late
  });

  it('a too-late train stays on the card until five minutes remain', () => {
    const soon = (s: number) => train('a', now + seconds(s));
    const next = train('b', now + minutes(20));
    const late = plan([soon(5 * 60), next], now, walk9);
    expect(late.kind).toBe('TOO_LATE');
    expect(late.primary!.id).toBe('a');
    expect(late.following.map((d) => d.id)).toEqual(['b']); // the next train is already listed after it
    const gone = plan([soon(5 * 60 - 1), next], now, walk9);
    expect(gone.kind).toBe('CATCHABLE');
    expect(gone.primary!.id).toBe('b');
    expect(gone.skipReason).toBe('EARLIER_TOO_TIGHT');
  });

  it('only a very close train left is "may miss"', () => {
    expect(plan([train('a', now + minutes(4))], now, walk9).kind).toBe('MAY_MISS');
  });

  it('a short walk on another track still needs the run floor', () => {
    // A 3-minute walk could reach a train 4:30 out, but only the near-home track may go below the running floor.
    const short = plannerSettings({ walk: minutes(3) });
    const tight = train('a', now + seconds(4 * 60 + 30), { track: '3' });
    const next = train('b', now + minutes(20), { track: '3' });
    const p = plan([tight, next], now, short);
    expect(p.primary!.id).toBe('b');
    expect(p.skipReason).toBe('RUN_TOO_SOON');
  });

  it('the near-home track keeps its own short walk below the run floor', () => {
    const s = plannerSettings({ walk: minutes(9), trackWalk: { '6': minutes(5) } });
    const p = plan([train('a', now + minutes(6), { track: '6' })], now, s);
    expect(p.kind).toBe('CATCHABLE');
    expect(p.mustRun).toBe(false);
  });

  it('only cancelled trains give no primary but stay on the board', () => {
    const p = plan([train('a', now + minutes(30), { cancelled: true })], now, walk9);
    expect(p.kind).toBe('NONE');
    expect(p.primary).toBeNull();
    expect(p.board.map((d) => d.id)).toEqual(['a']);
  });

  it('replacement buses can be excluded', () => {
    const bus = train('bus', now + minutes(15), { bus: true });
    const rail = train('rail', now + minutes(30));
    expect(plan([bus, rail], now, walk9).primary!.id).toBe('bus');
    expect(plan([bus, rail], now, { ...walk9, includeReplacementBus: false }).primary!.id).toBe('rail');
  });

  it('following keeps the next three after the primary', () => {
    const list = Array.from({ length: 6 }, (_, i) => train(`t${i + 1}`, now + minutes(10 + (i + 1) * 10)));
    const p = plan(list, now, walk9);
    expect(p.primary!.id).toBe('t1');
    expect(p.following.map((d) => d.id)).toEqual(['t2', 't3', 't4']);
  });

  it('without a near-home track, no track may be caught below the run floor', () => {
    // New with configurable stations: the track-6 exception is a setting, not a rule for everyone.
    const s = plannerSettings({ walk: minutes(9), trackWalk: { '6': minutes(5) }, nearHomeTrack: null });
    const tight = train('a', now + minutes(6), { track: '6' });
    const later = train('b', now + minutes(20), { track: '6' });
    const p = plan([tight, later], now, s);
    expect(p.primary!.id).toBe('a');
    expect(p.kind).toBe('TOO_LATE');
  });
});
