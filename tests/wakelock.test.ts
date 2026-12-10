import { describe, expect, it } from 'vitest';
import { ScreenWake } from '../src/app/wakelock.ts';

class FakeDoc extends EventTarget {
  visibilityState: DocumentVisibilityState = 'visible';
  setVisible(v: boolean) {
    this.visibilityState = v ? 'visible' : 'hidden';
    this.dispatchEvent(new Event('visibilitychange'));
  }
}

class FakeSentinel extends EventTarget {
  released = false;
  async release() {
    if (this.released) return;
    this.released = true;
    this.dispatchEvent(new Event('release'));
  }
}

/** A wake lock API that refuses the first `refusals` requests (as some browsers do without a user gesture). */
function fakeApi(refusals = 0) {
  const granted: FakeSentinel[] = [];
  let calls = 0;
  return {
    granted,
    get calls() { return calls; },
    async request() {
      calls++;
      if (refusals-- > 0) throw new DOMException('needs a gesture', 'NotAllowedError');
      const s = new FakeSentinel();
      granted.push(s);
      return s;
    },
  };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

describe('keeping the screen on', () => {
  it('holds the lock while visible, and takes it again after the page comes back', async () => {
    const doc = new FakeDoc();
    const api = fakeApi();
    const wake = new ScreenWake(api, doc as unknown as Document);
    const seen: string[] = [];
    wake.onChange((s) => seen.push(s));
    wake.setEnabled(true);
    await settle();
    expect(wake.status).toBe('active');
    // The browser releases the lock when the page is hidden.
    doc.setVisible(false);
    await api.granted[0]!.release();
    await settle();
    expect(wake.status).toBe('waiting');
    doc.setVisible(true);
    await settle();
    expect(wake.status).toBe('active');
    expect(api.calls).toBe(2);
    expect(seen).toContain('active');
  });

  it('retries on the next touch when the browser first refuses', async () => {
    const doc = new FakeDoc();
    const api = fakeApi(1);
    const wake = new ScreenWake(api, doc as unknown as Document);
    wake.setEnabled(true);
    await settle();
    expect(wake.status).toBe('waiting');
    doc.dispatchEvent(new Event('pointerdown'));
    await settle();
    expect(wake.status).toBe('active');
  });

  it('turning the setting off releases the lock', async () => {
    const doc = new FakeDoc();
    const api = fakeApi();
    const wake = new ScreenWake(api, doc as unknown as Document);
    wake.setEnabled(true);
    await settle();
    wake.setEnabled(false);
    await settle();
    expect(wake.status).toBe('off');
    expect(api.granted[0]!.released).toBe(true);
    doc.dispatchEvent(new Event('pointerdown'));
    await settle();
    expect(api.calls).toBe(1); // no new request while off
  });

  it('says so when the browser has no wake lock', async () => {
    const wake = new ScreenWake(null as never, new FakeDoc() as unknown as Document);
    wake.setEnabled(true);
    await settle();
    expect(wake.status).toBe('unsupported');
  });
});
