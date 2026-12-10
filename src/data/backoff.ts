import { HOUR, MINUTE, SECOND, type Duration } from '../core/time.ts';

/** Exponential backoff with ±10 % jitter; honours a server Retry-After when larger (capped at one hour). */
export class Backoff {
  private failures = 0;

  constructor(
    private readonly base: Duration = 15 * SECOND,
    private readonly max: Duration = 5 * MINUTE,
    private readonly random: () => number = Math.random,
  ) {}

  reset(): void {
    this.failures = 0;
  }

  next(retryAfter: Duration | null = null): Duration {
    const exp = Math.min(this.base * 2 ** Math.min(this.failures, 5), this.max);
    this.failures++;
    const jitter = 0.9 + this.random() * 0.2;
    const d = Math.trunc(exp * jitter);
    return retryAfter !== null && retryAfter > d ? Math.min(retryAfter, HOUR) : d;
  }
}
