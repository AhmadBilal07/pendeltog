/**
 * Keeps the screen on with the Screen Wake Lock API while the app is visible and the setting is on.
 * Browsers release the lock whenever the page is hidden; it is asked for again when the page comes back,
 * and, if a browser refuses without a user gesture, again on the next touch or key press.
 */

export type WakeStatus =
  | 'off' // the setting is off
  | 'active' // the screen stays on
  | 'waiting' // asked for, or the page is hidden; will retry
  | 'unsupported'; // this browser has no wake lock (older iOS, many TVs): use the device's own setting

/** Minimal shape of navigator.wakeLock, so environments without it still type-check and test. */
interface Sentinel extends EventTarget { released: boolean; release(): Promise<void> }
interface WakeLockApi { request(type: 'screen'): Promise<Sentinel> }

export class ScreenWake {
  private enabled = false;
  private sentinel: Sentinel | null = null;
  private pending = false;
  private listeners = new Set<(s: WakeStatus) => void>();
  private lastStatus: WakeStatus = 'off';

  constructor(
    private readonly api: WakeLockApi | undefined = (navigator as unknown as { wakeLock?: WakeLockApi }).wakeLock,
    private readonly doc: Document = document,
  ) {
    doc.addEventListener('visibilitychange', () => void this.sync());
    // A browser may need a user gesture first; any touch or key press retries.
    const retry = () => { if (this.enabled && !this.sentinel) void this.sync(); };
    doc.addEventListener('pointerdown', retry, true);
    doc.addEventListener('keydown', retry, true);
  }

  get status(): WakeStatus {
    if (!this.enabled) return 'off';
    if (!this.api) return 'unsupported';
    return this.sentinel && !this.sentinel.released ? 'active' : 'waiting';
  }

  onChange(listener: (s: WakeStatus) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  setEnabled(on: boolean): void {
    this.enabled = on;
    void this.sync();
  }

  private emit(): void {
    const s = this.status;
    if (s === this.lastStatus) return;
    this.lastStatus = s;
    for (const l of this.listeners) l(s);
  }

  private async sync(): Promise<void> {
    if (!this.enabled || this.doc.visibilityState !== 'visible') {
      const held = this.sentinel;
      this.sentinel = null;
      if (held && !held.released && !this.enabled) await held.release().catch(() => undefined);
      this.emit();
      return;
    }
    if (!this.api || this.pending || (this.sentinel && !this.sentinel.released)) {
      this.emit();
      return;
    }
    this.pending = true;
    try {
      const s = await this.api.request('screen');
      s.addEventListener('release', () => {
        if (this.sentinel === s) this.sentinel = null;
        this.emit();
        void this.sync(); // released by the system while visible (e.g. battery saver ended): try again
      });
      if (this.enabled) this.sentinel = s;
      else await s.release();
    } catch (e) {
      console.info('Wake lock not granted yet; will retry on the next touch or key press', e);
    } finally {
      this.pending = false;
      this.emit();
    }
  }
}

/** iPhone or iPad (iPadOS reports itself as a Mac with touch). */
export function isAppleMobile(nav: Navigator = navigator): boolean {
  return /iPhone|iPad|iPod/.test(nav.userAgent) || (/Macintosh/.test(nav.userAgent) && nav.maxTouchPoints > 1);
}

/** Running as an installed app (home-screen icon), where iOS allows the wake lock. */
export function isInstalled(): boolean {
  return matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches
    || (navigator as unknown as { standalone?: boolean }).standalone === true;
}
