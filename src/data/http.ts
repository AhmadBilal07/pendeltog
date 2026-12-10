import { SECOND, type Instant } from '../core/time.ts';
import { HttpStatusError, ProviderFormatError, retryAfter } from './errors.ts';

/** The fetch function, injectable so tests can answer requests themselves. */
export type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

const TIMEOUT = 20 * SECOND;

/** A signal that aborts after `ms`, also on browsers without AbortSignal.timeout. */
function timeoutSignal(ms: number): AbortSignal {
  if (typeof AbortSignal.timeout === 'function') return AbortSignal.timeout(ms);
  const c = new AbortController();
  setTimeout(() => c.abort(new DOMException('The request timed out', 'TimeoutError')), ms);
  return c.signal;
}

export interface JsonResponse {
  json: unknown;
  headers: Headers;
}

/**
 * Fetches and parses JSON. A non-2xx status throws HttpStatusError (with Retry-After when the provider
 * exposes it); a body that is not JSON throws ProviderFormatError; a network failure or timeout rejects
 * with the browser's own error (mapped to "No connection" by toRefreshFailure).
 */
export async function fetchJson(fetchFn: Fetch, url: string, init: RequestInit, provider: string, now: Instant): Promise<JsonResponse> {
  const response = await fetchFn(url, { ...init, signal: timeoutSignal(TIMEOUT) });
  if (!response.ok) {
    throw new HttpStatusError(response.status, retryAfter(response.headers.get('Retry-After'), now), `${provider} HTTP ${response.status}`);
  }
  const text = await response.text();
  if (text.trim() === '') throw new ProviderFormatError(`${provider}: empty response`);
  try {
    return { json: JSON.parse(text), headers: response.headers };
  } catch {
    throw new ProviderFormatError(`${provider}: malformed response`);
  }
}
