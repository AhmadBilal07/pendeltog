import { useEffect, useId, useRef, useState } from 'react';
import { type Route, type Station } from '../core/route.ts';
import { DEFAULT_SETTINGS, SettingsLimits, sanitized, type AppSettings } from '../core/settings.ts';
import type { StationSearch } from '../data/stations.ts';
import { isAppleMobile, isInstalled, type WakeStatus } from '../app/wakelock.ts';
import { Oslo, type Instant } from '../core/time.ts';
import { StationPicker } from './StationPicker.tsx';

interface Props {
  settings: AppSettings;
  route: Route;
  /** Tracks seen in today's departures, offered as suggestions. */
  knownTracks: string[];
  wakeStatus: WakeStatus;
  search: StationSearch;
  firstRun: boolean;
  onSettings: (s: AppSettings) => void;
  onRoute: (r: Route) => void;
  onClose: () => void;
  /** When departures and weather were last fetched. */
  fetched: { departures: Instant | null; weather: Instant | null; demo: boolean };
}

interface Range { min: number; max: number }

/** A whole-number field: the value changes only when the text is a number in range; leaving the field shows the saved value. */
function NumberField({ label, value, range, unit, onChange }: { label: string; value: number; range: Range; unit: string; onChange: (v: number) => void }) {
  const id = useId();
  const [text, setText] = useState<string | null>(null);
  return (
    <div className="pt-field">
      <label htmlFor={id}>{label}</label>
      <span className="pt-with-unit">
        <input
          id={id} type="number" inputMode="numeric" min={range.min} max={range.max} step={1}
          value={text ?? String(value)}
          onChange={(e) => {
            setText(e.target.value);
            const v = Number(e.target.value);
            if (e.target.value.trim() !== '' && Number.isInteger(v) && v >= range.min && v <= range.max) onChange(v);
          }}
          onBlur={() => setText(null)}
        />
        <span className="pt-muted">{unit}</span>
      </span>
    </div>
  );
}

function Toggle({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void }) {
  const id = useId();
  return (
    <div className="pt-field pt-toggle">
      <label htmlFor={id}>
        {label}
        {hint && <span className="pt-hint pt-block">{hint}</span>}
      </label>
      <input id={id} type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    </div>
  );
}

const toTime = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const fromTime = (t: string): number | null => {
  const m = /^(\d{2}):(\d{2})/.exec(t);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

function TimeField({ label, value, onChange }: { label: string; value: number; onChange: (m: number) => void }) {
  const id = useId();
  return (
    <div className="pt-field">
      <label htmlFor={id}>{label}</label>
      <input id={id} type="time" value={toTime(value)} onChange={(e) => {
        const m = fromTime(e.target.value);
        if (m !== null) onChange(m);
      }} />
    </div>
  );
}

/** Walking times for single tracks. */
function TrackWalks({ s, knownTracks, update }: { s: AppSettings; knownTracks: string[]; update: (p: Partial<AppSettings>) => void }) {
  const id = useId();
  const [track, setTrack] = useState('');
  const [minutes, setMinutes] = useState('');
  const entries = Object.entries(s.trackWalkMinutes).sort(([a], [b]) => a.localeCompare(b, 'no', { numeric: true }));
  const m = Number(minutes);
  const t = track.trim();
  const free = knownTracks.filter((k) => !(k in s.trackWalkMinutes));
  const canAdd = t !== '' && t.length <= 8 && Number.isInteger(m) && m >= SettingsLimits.WALK_MINUTES.min && m <= SettingsLimits.WALK_MINUTES.max;

  function remove(tr: string) {
    const rest = { ...s.trackWalkMinutes };
    delete rest[tr];
    update({ trackWalkMinutes: rest });
  }

  // Collapsed by default; opened to see or change the walks.
  return (
    <details className="pt-accordion pt-tracks">
      <summary>
        <span>Walk per track</span>
      </summary>
      <p className="pt-hint">Home → Track</p>
      {entries.length > 0 && (
        <ul className="pt-track-list">
          {entries.map(([tr, mins]) => (
            <li key={tr}>
              <span>Track {tr}</span>
              <span>{mins} min</span>
              <button type="button" className="pt-icon" onClick={() => remove(tr)} aria-label={`Delete track ${tr}`} title="Delete">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2m3 0-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6M10 11v6M14 11v6" />
                </svg>
              </button>
            </li>
          ))}
        </ul>
      )}
      {/* Every track of the station has a walk: nothing left to add. */}
      {!(knownTracks.length > 0 && free.length === 0) && <div className="pt-track-add">
        <label htmlFor={`${id}-t`} className="pt-sr">Track</label>
        {free.length > 0 ? (
          // The station's tracks from Entur, minus those that already have a walk.
          <select id={`${id}-t`} className={track ? undefined : 'pt-placeholder'} value={track} onChange={(e) => setTrack(e.target.value)}>
            <option value="">Track</option>
            {free.map((k) => <option key={k} value={k}>Track {k}</option>)}
          </select>
        ) : (
          // Tracks unknown (offline, or a station without track numbers): type one.
          <input id={`${id}-t`} value={track} placeholder="Track" onChange={(e) => setTrack(e.target.value)} size={4} autoComplete="off" />
        )}
        <label htmlFor={`${id}-m`} className="pt-sr">Walk, minutes</label>
        <input id={`${id}-m`} placeholder="Walk" type="number" inputMode="numeric" min={1} max={60} value={minutes} onChange={(e) => setMinutes(e.target.value)} />
        <span className="pt-muted">min</span>
        <button type="button" className="pt-secondary pt-add" disabled={!canAdd} aria-label="Add track walk" title="Add" onClick={() => {
          update({ trackWalkMinutes: { ...s.trackWalkMinutes, [t]: m } });
          setTrack('');
          setMinutes('');
        }}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
        </button>
      </div>}
    </details>
  );
}

/** What keeping the screen on is doing right now, and what to do when the browser cannot. */
/** A hint only when something needs the user's attention; none when keeping the screen on simply works (or is off). */
function wakeHint(status: WakeStatus): string {
  const apple = isAppleMobile();
  switch (status) {
    case 'active':
      return apple && !isInstalled()
        ? 'On while Pendeltog is open. For full screen, use Share › Add to Home Screen.'
        : ''; // working as expected: nothing to explain
    case 'waiting':
      return 'Tap the screen once to let the browser keep it awake.';
    case 'unsupported':
      return apple
        ? 'This iPhone cannot keep the screen on from here. Update to iOS 18.4 or later and Add to Home Screen, or set Settings › Display & Brightness › Auto-Lock › Never.'
        : 'This browser cannot keep the screen on. Turn off the screen timeout in the device settings instead.';
    default:
      return '';
  }
}

/** The settings screen. Every change is saved on this device at once. */
/** Asks before resetting: an in-app dialog (a browser confirm() would block a kiosk screen). */
function ConfirmReset({ onCancel, onConfirm }: { onCancel: () => void; onConfirm: () => void }) {
  const cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => cancel.current?.focus(), []);
  return (
    <div className="pt-confirm-backdrop" onClick={onCancel}>
      <div
        className="pt-confirm" role="alertdialog" aria-modal="true" aria-labelledby="reset-title" aria-describedby="reset-text"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => { if (e.key === 'Escape' || e.key === 'GoBack' || e.key === 'BrowserBack') { e.preventDefault(); e.stopPropagation(); onCancel(); } }}
      >
        <h3 id="reset-title">Reset settings?</h3>
        <p id="reset-text">Your walking times, track walks, train and display settings go back to the defaults. Your route stays. This cannot be undone.</p>
        <div className="pt-confirm-actions">
          <button type="button" className="pt-secondary" ref={cancel} onClick={onCancel}>Cancel</button>
          <button type="button" className="pt-danger" onClick={onConfirm}>Reset</button>
        </div>
      </div>
    </div>
  );
}

/** The data credits and when departures were last fetched: "Entur · MET Norway · Last updated 11:37 PM". */
function creditsText(fetched: Props['fetched']): string {
  if (fetched.demo) return 'Entur · MET Norway · Demo data';
  return `Entur · MET Norway${fetched.departures === null ? '' : ` · Last updated ${Oslo.time12(fetched.departures)}`}`;
}

export function Settings({ settings: s, route, knownTracks, wakeStatus, search, firstRun, onSettings, onRoute, onClose, fetched }: Props) {
  // The latest route and settings, for changes that land later than the render that set them up: "Use my location"
  // answers after up to 15 s, and must not put back a station or setting changed in the meantime.
  const latest = useRef({ s, route });
  latest.current = { s, route };
  const update = (p: Partial<AppSettings>) => onSettings(sanitized({ ...latest.current.s, ...p }));
  const [confirmReset, setConfirmReset] = useState(false);

  function setRoute(from: Station, to: Station) {
    if (from.id === to.id) return;
    // Track walks belong to the station you leave from: a new From station starts without them.
    if (from.id !== latest.current.route.from.id) update({ trackWalkMinutes: {} });
    onRoute({ from, to });
  }

  return (
    <div className="pt-overlay" role="dialog" aria-modal="true" aria-labelledby="settings-title">
      <div className="pt-panel">
        <header className="pt-panel-head">
          <h1 id="settings-title">{firstRun ? 'Welcome to Pendeltog' : 'Settings'}</h1>
        </header>
        {firstRun && <p>Choose the station you leave from and where you are going. Everything is saved on this device only.</p>}

        <section aria-labelledby="sec-route">
          <h2 id="sec-route">Route</h2>
          <div className="pt-route">
            <StationPicker label="From" value={route.from} otherId={route.to.id} search={search} onChange={(st) => setRoute(st, latest.current.route.to)} />
            <div className="pt-swap">
              <button type="button" className="pt-secondary" onClick={() => setRoute(latest.current.route.to, latest.current.route.from)} aria-label="Swap From and To" title="Swap From and To"><span className="pt-swap-h">⇄</span><span className="pt-swap-v">⇅</span></button>
            </div>
            <StationPicker label="To" value={route.to} otherId={route.from.id} search={search} onChange={(st) => setRoute(latest.current.route.from, st)} />
          </div>
        </section>

        <section aria-labelledby="sec-walk">
          <h2 id="sec-walk">Walking to the station</h2>
          <div className="pt-pair">
            <NumberField label="Walk from home to platform" value={s.walkMinutes} range={SettingsLimits.WALK_MINUTES} unit="min" onChange={(v) => update({ walkMinutes: v })} />
            {/* Added to every walk (usual and per track) in heavy snow or sleet. */}
            <NumberField label="Bad weather buffer" value={s.badWeatherExtraMinutes} range={SettingsLimits.EXTRA_MINUTES} unit="min" onChange={(v) => update({ badWeatherExtraMinutes: v })} />
          </div>
          <TrackWalks s={s} knownTracks={knownTracks} update={update} />
        </section>

        <section aria-labelledby="sec-trains">
          <h2 id="sec-trains">Trains</h2>
          <Toggle label="Include replacement buses" checked={s.includeReplacementBus} onChange={(v) => update({ includeReplacementBus: v })} />
        </section>

        <section aria-labelledby="sec-display" className="pt-grid">
          <h2 id="sec-display">Display</h2>
          <Toggle label="Keep the screen on" hint={wakeHint(wakeStatus)} checked={s.keepScreenOn} onChange={(v) => update({ keepScreenOn: v })} />
          <Toggle label="24-hour clock" checked={s.clock24} onChange={(v) => update({ clock24: v })} />
          <Toggle label="Dim at night" checked={s.dimEnabled} onChange={(v) => update({ dimEnabled: v })} />
          {s.dimEnabled && (
            <div className="pt-pair pt-span">
              <TimeField label="From" value={s.dimStartMinute} onChange={(m) => update({ dimStartMinute: m })} />
              <TimeField label="Until" value={s.dimEndMinute} onChange={(m) => update({ dimEndMinute: m })} />
            </div>
          )}
        </section>

        {/* The credits end the content; the bar below holds only the buttons, as slim as the header. */}
        <p className="pt-hint pt-credits">{creditsText(fetched)}</p>

        <footer className="pt-panel-foot">
          <div className="pt-foot-actions">
            <button type="button" className="pt-secondary" onClick={() => setConfirmReset(true)}>Reset</button>
            <button type="button" onClick={onClose}>{firstRun ? 'Start' : 'Done'}</button>
          </div>
        </footer>
        {confirmReset && (
          <ConfirmReset
            onCancel={() => setConfirmReset(false)}
            onConfirm={() => {
              setConfirmReset(false);
              onSettings(DEFAULT_SETTINGS);
            }}
          />
        )}
      </div>
    </div>
  );
}
