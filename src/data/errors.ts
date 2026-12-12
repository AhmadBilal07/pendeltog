import { HOUR, SECOND, type Duration, type Instant } from '../core/time.ts';

/** Non-2xx response. `retryAfter` is parsed from Retry-After when present (429/503). */
export class HttpStatusError extends Error {
  override name = 'HttpStatusError';
  constructor(readonly code: number, readonly retryAfter: Duration | null, message: string) {
    super(message);
  }
}

/** The provider answered, but not with data we can use (malformed JSON, missing fields). */
export class ProviderFormatError extends Error {
  override name = 'ProviderFormatError';
}

export type RefreshOutcome =
  | { kind: 'ok' }
  /** Another refresh of the same data is already running; nothing was fetched. */
  | { kind: 'skipped' }
  | { kind: 'failed'; message: string; retryAfter: Duration | null };

/** Short, user-readable reason for a failed refresh. Never includes raw response text. */
/** The failure message for an unreachable network or a request that timed out (see toRefreshFailure). */
export const NO_CONNECTION = 'No connection';

export function toRefreshFailure(e: unknown): Extract<RefreshOutcome, { kind: 'failed' }> {
  const failed = (message: string, retryAfter: Duration | null = null) => ({ kind: 'failed' as const, message, retryAfter });
  if (e instanceof HttpStatusError) {
    if (e.code === 429) return failed('Rate limited by provider', e.retryAfter);
    if (e.code === 403) return failed('Request refused (check the client name)', e.retryAfter);
    if (e.code >= 400 && e.code <= 499) return failed(`Request rejected (${e.code})`, e.retryAfter);
    return failed(`Server error ${e.code}`, e.retryAfter);
  }
  if (e instanceof ProviderFormatError) return failed(`Unexpected data: ${e.message}`);
  // fetch() rejects with a TypeError when the network is unreachable, and with an AbortError or
  // TimeoutError when the request is cancelled or times out.
  if (e instanceof TypeError) return failed(NO_CONNECTION);
  if (e instanceof Error && (e.name === 'AbortError' || e.name === 'TimeoutError')) return failed(NO_CONNECTION);
  return failed(e instanceof Error ? e.name : 'Error');
}

const MAX_RETRY_AFTER = HOUR;
const HTTP_DATE = /^[A-Za-z]{3}, \d{1,2} [A-Za-z]{3} \d{4} \d{2}:\d{2}(?::\d{2})? GMT$/;

/** An RFC 1123 HTTP date ("Tue, 08 Dec 2026 08:42:00 GMT"), or null. */
export function httpDate(value: string | null): Instant | null {
  if (value === null || !HTTP_DATE.test(value.trim())) return null;
  const t = Date.parse(value);
  return Number.isNaN(t) ? null : t;
}

/** Retry-After as seconds or an HTTP date, capped at one hour; null when missing, malformed or in the past. */
export function retryAfter(value: string | null, now: Instant): Duration | null {
  const v = value?.trim();
  if (!v) return null;
  let wait: Duration | null;
  if (/^-?\d+$/.test(v)) wait = Math.max(1, Number(v)) * SECOND;
  else {
    const at = httpDate(v);
    wait = at !== null && at - now >= 0 ? at - now : null;
  }
  return wait === null ? null : Math.min(wait, MAX_RETRY_AFTER);
}
