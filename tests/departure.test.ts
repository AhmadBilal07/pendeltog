import { describe, expect, it } from 'vitest';
import { delayMinutes, deriveStatus, effective, isRealtime, trackChanged } from '../src/core/departure.ts';
import { seconds } from '../src/core/time.ts';
import { oslo, train } from './support.ts';

/** Ported from DepartureTest.kt. */
describe('departure', () => {
  const planned = oslo(2026, 12, 8, 9, 22);

  it('delay is truncated to whole minutes and starts at sixty seconds', () => {
    expect(delayMinutes(train('a', planned, { expected: planned + seconds(59) }))).toBe(0);
    expect(delayMinutes(train('a', planned, { expected: planned + seconds(60) }))).toBe(1);
    expect(delayMinutes(train('a', planned, { expected: planned + seconds(4 * 60 + 30) }))).toBe(4);
  });

  it('an early train is on time with no delay', () => {
    const early = train('a', planned, { expected: planned - seconds(120) });
    expect(delayMinutes(early)).toBe(0);
    expect(early.status).toBe('ON_TIME');
    expect(effective(early)).toBe(planned - seconds(120));
  });

  it('the status threshold matches the delay threshold', () => {
    expect(deriveStatus(false, false, false, planned, planned + seconds(59))).toBe('ON_TIME');
    expect(deriveStatus(false, false, false, planned, planned + seconds(60))).toBe('DELAYED');
  });

  it('status precedence is cancelled, then bus, then uncertain, then scheduled-only', () => {
    expect(deriveStatus(true, true, true, planned, planned)).toBe('CANCELLED');
    expect(deriveStatus(false, true, true, planned, planned)).toBe('REPLACEMENT_BUS');
    expect(deriveStatus(false, false, true, planned, planned)).toBe('UNCERTAIN');
    expect(deriveStatus(false, false, false, planned, null)).toBe('SCHEDULED_ONLY');
  });

  it('realtime follows the expected time', () => {
    expect(isRealtime(train('a', planned))).toBe(true);
    expect(isRealtime(train('a', planned, { expected: null }))).toBe(false);
    expect(effective(train('a', planned, { expected: null }))).toBe(planned);
  });

  it('a track change needs both tracks', () => {
    expect(trackChanged(train('a', planned, { track: '4', scheduledTrack: '3' }))).toBe(true);
    expect(trackChanged(train('a', planned, { track: '3', scheduledTrack: '3' }))).toBe(false);
    expect(trackChanged(train('a', planned, { track: null, scheduledTrack: '3' }))).toBe(false);
    expect(train('a', planned, { track: null }).track).toBeNull();
  });
});
