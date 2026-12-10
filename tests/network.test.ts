import { describe, expect, it } from 'vitest';
import { HOUR, minutes, seconds } from '../src/core/time.ts';
import { HttpStatusError, ProviderFormatError, retryAfter, toRefreshFailure } from '../src/data/errors.ts';
import { oslo } from './support.ts';

/** Ported from NetworkTest.kt. */
describe('network errors and Retry-After', () => {
  const now = oslo(2026, 12, 8, 9, 12);

  it('Retry-After as seconds', () => {
    expect(retryAfter('30', now)).toBe(seconds(30));
    expect(retryAfter('0', now)).toBe(seconds(1));
    expect(retryAfter('-5', now)).toBe(seconds(1));
  });

  it('Retry-After is capped at one hour', () => {
    expect(retryAfter('999999', now)).toBe(HOUR);
    // An HTTP date far in the future must not park a provider for days.
    expect(retryAfter('Wed, 21 Oct 2037 07:28:00 GMT', now)).toBe(HOUR);
  });

  it('Retry-After as an HTTP date', () => {
    expect(retryAfter('Tue, 08 Dec 2026 08:42:00 GMT', now)).toBe(minutes(30)); // 09:42 Oslo = 30 min after 09:12
  });

  it('Retry-After ignores past, malformed and missing values', () => {
    expect(retryAfter('Mon, 07 Dec 2026 08:00:00 GMT', now)).toBeNull();
    expect(retryAfter('soon', now)).toBeNull();
    expect(retryAfter(null, now)).toBeNull();
  });

  it('failures map to short user messages', () => {
    expect(toRefreshFailure(new HttpStatusError(429, seconds(5), 'x')).message).toBe('Rate limited by provider');
    expect(toRefreshFailure(new HttpStatusError(429, seconds(5), 'x')).retryAfter).toBe(seconds(5));
    expect(toRefreshFailure(new HttpStatusError(403, null, 'x')).message).toBe('Request refused (check the client name)');
    expect(toRefreshFailure(new HttpStatusError(404, null, 'x')).message).toBe('Request rejected (404)');
    expect(toRefreshFailure(new HttpStatusError(503, null, 'x')).message).toBe('Server error 503');
    expect(toRefreshFailure(new ProviderFormatError('no stop')).message).toBe('Unexpected data: no stop');
    expect(toRefreshFailure(new TypeError('Failed to fetch')).message).toBe('No connection');
    expect(toRefreshFailure(new DOMException('timed out', 'TimeoutError')).message).toBe('No connection');
  });

  it('unknown errors never leak raw messages', () => {
    expect(toRefreshFailure(new RangeError('<html>secret page</html>')).message).toBe('RangeError');
    expect(toRefreshFailure('<html>secret</html>').message).toBe('Error');
  });
});
