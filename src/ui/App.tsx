import { useCallback, useEffect, useRef, useState } from 'react';
import type { DisplayController } from '../app/controller.ts';
import type { Preferences } from '../app/persist.ts';
import type { ScreenWake, WakeStatus } from '../app/wakelock.ts';
import type { Route } from '../core/route.ts';
import type { AppSettings } from '../core/settings.ts';
import type { StationSearch } from '../data/stations.ts';
import { onSceneMessage } from '../scene/scene.ts';
import { Settings } from './Settings.tsx';

interface Props {
  display: DisplayController;
  prefs: Preferences;
  search: StationSearch;
  wake: ScreenWake;
  /** No route saved yet: open on the welcome screen. */
  firstRun: boolean;
  /** ?demo: sample data for this visit only, never saved. */
  demoVisit: boolean;
}

const GEAR_VISIBLE_MS = 4000;

/**
 * The app's own UI above the scene. Settings open with a 2-second press anywhere, the S key, or the gear
 * button that appears briefly when a mouse moves or a remote/keyboard key is pressed (laptops and TVs).
 */
export function App({ display, prefs, search, wake, firstRun: initialFirstRun, demoVisit }: Props) {
  const [firstRun, setFirstRun] = useState(initialFirstRun);
  const [open, setOpen] = useState(initialFirstRun);
  /** Saved settings; the display may run them with demo data for this visit. */
  const [settings, setSettings] = useState<AppSettings>(() => ({ ...prefs.loadSettings(), dataMode: 'LIVE' }));
  const [demoOnlyNow, setDemoOnlyNow] = useState(demoVisit);
  const shown: AppSettings = demoOnlyNow ? { ...settings, dataMode: 'DEMO' } : settings;
  const [route, setRoute] = useState<Route>(display.currentRoute);
  const [gear, setGear] = useState(false);
  /** The From station's tracks, for the track dropdowns in Settings. */
  const [stationTracks, setStationTracks] = useState<string[]>([]);
  useEffect(() => {
    if (!open) return;
    let live = true;
    void display.stationTracks(route.from.id).then((t) => { if (live) setStationTracks(t); });
    return () => { live = false; };
  }, [open, route.from.id, display]);
  const [wakeStatus, setWakeStatus] = useState<WakeStatus>(wake.status);
  useEffect(() => {
    setWakeStatus(wake.status);
    return wake.onChange(setWakeStatus);
  }, [wake]);
  const gearTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const gearButton = useRef<HTMLButtonElement>(null);
  const opener = useRef<Element | null>(null);

  const openSettings = useCallback(() => {
    opener.current = document.activeElement;
    setGear(false);
    setOpen(true);
  }, []);

  const close = useCallback(() => {
    if (firstRun) {
      prefs.saveRoute(display.currentRoute); // keeps the default route if it was not changed
      setFirstRun(false);
    }
    setOpen(false);
    if (opener.current instanceof HTMLElement) opener.current.focus();
  }, [firstRun, prefs, display]);

  useEffect(() => onSceneMessage((m) => {
    if (m === 'openSettings') openSettings();
  }), [openSettings]);

  const showGear = useCallback((focus: boolean) => {
    setGear(true);
    if (focus) requestAnimationFrame(() => gearButton.current?.focus());
    if (gearTimer.current) clearTimeout(gearTimer.current);
    gearTimer.current = setTimeout(() => setGear(false), GEAR_VISIBLE_MS);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (open) {
        if (e.key === 'Escape' || e.key === 'GoBack' || e.key === 'BrowserBack') {
          e.preventDefault();
          close();
        }
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 's' || e.key === 'S' || e.key === 'ContextMenu') {
        e.preventDefault();
        openSettings();
      } else {
        // A remote's arrow or OK key with nothing focused: show the gear and put focus on it. With focus already
        // somewhere (the gear, the card, the board's list being scrolled), the key is for that: the gear only shows.
        const a = document.activeElement;
        showGear(a === null || a === document.body);
      }
    };
    const onMove = (e: PointerEvent) => { if (!open && e.pointerType === 'mouse') showGear(false); };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointermove', onMove);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointermove', onMove);
    };
  }, [open, close, openSettings, showGear]);

  const changeSettings = (next: AppSettings) => {
    // Switching demo mode in Settings is a real choice: it ends the visit-only demo and is saved.
    const toggledDemo = next.dataMode !== shown.dataMode;
    const saved = toggledDemo ? next : { ...next, dataMode: settings.dataMode };
    if (toggledDemo) setDemoOnlyNow(false);
    prefs.saveSettings(saved);
    setSettings(saved);
    wake.setEnabled(saved.keepScreenOn);
    display.setSettings(toggledDemo || !demoOnlyNow ? saved : { ...saved, dataMode: 'DEMO' });
  };

  const changeRoute = (r: Route) => {
    prefs.saveRoute(r);
    setRoute(r);
    display.setRoute(r);
  };

  return (
    <>
      {!open && (
        <button
          ref={gearButton}
          type="button"
          className={`pt-gear${gear ? ' pt-shown' : ''}`}
          aria-label="Settings"
          tabIndex={gear ? 0 : -1}
          onClick={openSettings}
          onFocus={() => showGear(false)}
        >
          ⚙
        </button>
      )}
      {open && (
        <Settings
          settings={shown}
          route={route}
          knownTracks={[...new Set([...stationTracks, ...display.knownTracks()])].sort((a, b) => a.localeCompare(b, 'no', { numeric: true }))}
          wakeStatus={wakeStatus}
          search={search}
          firstRun={firstRun}
          onSettings={changeSettings}
          onRoute={changeRoute}
          onClose={close}
          fetched={display.lastFetched()}
        />
      )}
    </>
  );
}
