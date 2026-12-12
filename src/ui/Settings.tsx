import { useEffect, useId, useRef, useState } from 'react';
import { DEFAULT_ROUTE, type Route, type Station } from '../core/route.ts';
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

/** Walking times for single tracks, and the closest track. */
function TrackWalks({ s, knownTracks, update }: { s: AppSettings; knownTracks: string[]; update: (p: Partial<AppSettings>) => void }) {
  const id = useId();
  const [track, setTrack] = useState('');
  const [minutes, setMinutes] = useState('');
  const entries = Object.entries(s.trackWalkMinutes).sort(([a], [b]) => a.localeCompare(b, 'no', { numeric: true }));
  const m = Number(minutes);
  const t = track.trim();
  const free = knownTracks.filter((k) => !(k in s.trackWalkMinutes));
  // Closest track: any track of the station, plus any with a walk set (they may not be in Entur's list).
  const allTracks = [...new Set([...knownTracks, ...entries.map(([tr]) => tr)])].sort((a, b) => a.localeCompare(b, 'no', { numeric: true }));
  const canAdd = t !== '' && t.length <= 8 && Number.isInteger(m) && m >= SettingsLimits.WALK_MINUTES.min && m <= SettingsLimits.WALK_MINUTES.max;

  function remove(tr: string) {
    const rest = { ...s.trackWalkMinutes };
    delete rest[tr];
    update({ trackWalkMinutes: rest, ...(s.nearHomeTrack === tr ? { nearHomeTrack: null } : {}) });
  }

  return (
    <div className="pt-tracks">
      <p className="pt-hint">Some tracks are closer than others. Add a walking time for a track that differs from the usual walk.</p>
      {entries.length > 0 && (
        <ul className="pt-track-list">
          {entries.map(([tr, mins]) => (
            <li key={tr}>
              <span>Track {tr}</span>
              <span>{mins} min</span>
              <button type="button" className="pt-link" onClick={() => remove(tr)} aria-label={`Remove track ${tr}`}>Remove</button>
            </li>
          ))}
        </ul>
      )}
      <div className="pt-track-add">
        <label htmlFor={`${id}-t`}>Track</label>
        {free.length > 0 ? (
          // The station's tracks from Entur, minus those that already have a walk.
          <select id={`${id}-t`} className={track ? undefined : 'pt-placeholder'} value={track} onChange={(e) => setTrack(e.target.value)}>
            <option value="">Choose</option>
            {free.map((k) => <option key={k} value={k}>Track {k}</option>)}
          </select>
        ) : (
          // Tracks unknown (offline, or a station without track numbers): type one.
          <input id={`${id}-t`} value={track} onChange={(e) => setTrack(e.target.value)} size={4} autoComplete="off" />
        )}
        <label htmlFor={`${id}-m`}>Walk</label>
        <input id={`${id}-m`} type="number" inputMode="numeric" min={1} max={60} value={minutes} onChange={(e) => setMinutes(e.target.value)} />
        <span className="pt-muted">min</span>
        <button type="button" className="pt-secondary" disabled={!canAdd} onClick={() => {
          update({ trackWalkMinutes: { ...s.trackWalkMinutes, [t]: m } });
          setTrack('');
          setMinutes('');
        }}>Add</button>
      </div>
      {allTracks.length > 0 && (
        <div className="pt-field">
          <label htmlFor={`${id}-near`}>Closest track</label>
          <select id={`${id}-near`} value={s.nearHomeTrack ?? ''} onChange={(e) => update({ nearHomeTrack: e.target.value || null })}>
            <option value="">None</option>
            {allTracks.map((tr) => <option key={tr} value={tr}>Track {tr}</option>)}
          </select>
        </div>
      )}
    </div>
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

/** "at 2:41 PM", with the day when it was not today. */
function fetchedText(at: Instant | null, now: Instant): string {
  if (at === null) return 'not yet';
  const sameDay = Oslo.date(at) === Oslo.date(now);
  return `at ${Oslo.time12(at)}${sameDay ? '' : ', ' + Oslo.dateLine(at)}`;
}

export function Settings({ settings: s, route, knownTracks, wakeStatus, search, firstRun, onSettings, onRoute, onClose, fetched }: Props) {
  const update = (p: Partial<AppSettings>) => onSettings(sanitized({ ...s, ...p }));
  const [confirmReset, setConfirmReset] = useState(false);

  function setRoute(from: Station, to: Station) {
    if (from.id === to.id) return;
    // Track walks belong to the station you leave from: a new From station starts without them.
    if (from.id !== route.from.id) update({ trackWalkMinutes: {}, nearHomeTrack: null });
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
            <StationPicker label="From" value={route.from} otherId={route.to.id} search={search} onChange={(st) => setRoute(st, route.to)} />
            <div className="pt-swap">
              <button type="button" className="pt-secondary" onClick={() => setRoute(route.to, route.from)} aria-label="Swap From and To" title="Swap From and To">⇄</button>
            </div>
            <StationPicker label="To" value={route.to} otherId={route.from.id} search={search} onChange={(st) => setRoute(route.from, st)} />
          </div>
        </section>

        <section aria-labelledby="sec-walk">
          <h2 id="sec-walk">Walking to the station</h2>
          <div className="pt-pair">
            <NumberField label="Usual walk to the platform" value={s.walkMinutes} range={SettingsLimits.WALK_MINUTES} unit="min" onChange={(v) => update({ walkMinutes: v })} />
            {/* Used in heavy snow or sleet; never shorter than the usual walk. */}
            <NumberField label="Walk in bad weather" value={s.badWeatherWalkMinutes} range={SettingsLimits.WALK_MINUTES} unit="min" onChange={(v) => update({ badWeatherWalkMinutes: v })} />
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
          <Toggle label="Dim at night" checked={s.dimEnabled} onChange={(v) => update({ dimEnabled: v })} />
          {s.dimEnabled && (
            <div className="pt-pair pt-span">
              <TimeField label="From" value={s.dimStartMinute} onChange={(m) => update({ dimStartMinute: m })} />
              <TimeField label="Until" value={s.dimEndMinute} onChange={(m) => update({ dimEndMinute: m })} />
            </div>
          )}
        </section>

        <footer className="pt-panel-foot">
          <div className="pt-foot-actions">
            <button type="button" className="pt-secondary" onClick={() => setConfirmReset(true)}>Reset</button>
            <button type="button" onClick={onClose}>{firstRun ? 'Start' : 'Done'}</button>
          </div>
          <p className="pt-hint pt-credits">
            {fetched.demo ? 'Demo data · departures from Entur and weather from MET Norway when live' : (
              <>Departures from Entur, last fetched {fetchedText(fetched.departures, Date.now())} · Weather from MET Norway, last fetched {fetchedText(fetched.weather, Date.now())}</>
            )}
          </p>
        </footer>
        {confirmReset && (
          <ConfirmReset
            onCancel={() => setConfirmReset(false)}
            onConfirm={() => {
              setConfirmReset(false);
              // The built-in track 6 walk is Drammen's; other stations start without track walks.
              onSettings(route.from.id === DEFAULT_ROUTE.from.id ? DEFAULT_SETTINGS : { ...DEFAULT_SETTINGS, trackWalkMinutes: {}, nearHomeTrack: null });
            }}
          />
        )}
      </div>
    </div>
  );
}
