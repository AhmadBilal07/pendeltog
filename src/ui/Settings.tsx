import { useId, useState } from 'react';
import { DEFAULT_ROUTE, type Route, type Station } from '../core/route.ts';
import { DEFAULT_SETTINGS, SettingsLimits, sanitized, type AppSettings } from '../core/settings.ts';
import type { StationSearch } from '../data/stations.ts';
import { isAppleMobile, isInstalled, type WakeStatus } from '../app/wakelock.ts';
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

/** Walking times for single tracks, and the track close to home. */
function TrackWalks({ s, knownTracks, update }: { s: AppSettings; knownTracks: string[]; update: (p: Partial<AppSettings>) => void }) {
  const id = useId();
  const [track, setTrack] = useState('');
  const [minutes, setMinutes] = useState('');
  const entries = Object.entries(s.trackWalkMinutes).sort(([a], [b]) => a.localeCompare(b, 'no', { numeric: true }));
  const m = Number(minutes);
  const t = track.trim();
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
        <input id={`${id}-t`} list={`${id}-known`} value={track} onChange={(e) => setTrack(e.target.value)} size={4} autoComplete="off" />
        <datalist id={`${id}-known`}>{knownTracks.map((k) => <option key={k} value={k} />)}</datalist>
        <label htmlFor={`${id}-m`}>Walk</label>
        <input id={`${id}-m`} type="number" inputMode="numeric" min={1} max={60} value={minutes} onChange={(e) => setMinutes(e.target.value)} />
        <span className="pt-muted">min</span>
        <button type="button" className="pt-secondary" disabled={!canAdd} onClick={() => {
          update({ trackWalkMinutes: { ...s.trackWalkMinutes, [t]: m } });
          setTrack('');
          setMinutes('');
        }}>Add</button>
      </div>
      {entries.length > 0 && (
        <div className="pt-field">
          <label htmlFor={`${id}-near`}>
            Track close to home
            <span className="pt-hint pt-block">You can still make this train when it is under 6½ minutes away, without running.</span>
          </label>
          <select id={`${id}-near`} value={s.nearHomeTrack ?? ''} onChange={(e) => update({ nearHomeTrack: e.target.value || null })}>
            <option value="">None</option>
            {entries.map(([tr]) => <option key={tr} value={tr}>Track {tr}</option>)}
          </select>
        </div>
      )}
    </div>
  );
}

/** What keeping the screen on is doing right now, and what to do when the browser cannot. */
function wakeHint(status: WakeStatus): string {
  const apple = isAppleMobile();
  switch (status) {
    case 'active':
      return apple && !isInstalled()
        ? 'On while Pendeltog is open. For full screen, use Share › Add to Home Screen.'
        : 'On: the screen stays awake while Pendeltog is open.';
    case 'waiting':
      return 'Tap the screen once to let the browser keep it awake.';
    case 'unsupported':
      return apple
        ? 'This iPhone cannot keep the screen on from here. Update to iOS 18.4 or later and Add to Home Screen, or set Settings › Display & Brightness › Auto-Lock › Never.'
        : 'This browser cannot keep the screen on. Turn off the screen timeout in the device settings instead.';
    default:
      return 'The screen sleeps as usual.';
  }
}

/** The settings screen. Every change is saved on this device at once. */
export function Settings({ settings: s, route, knownTracks, wakeStatus, search, firstRun, onSettings, onRoute, onClose }: Props) {
  const update = (p: Partial<AppSettings>) => onSettings(sanitized({ ...s, ...p }));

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
          <button type="button" onClick={onClose}>{firstRun ? 'Start' : 'Done'}</button>
        </header>
        {firstRun && <p>Choose the station you leave from and where you are going. Everything is saved on this device only.</p>}

        <section aria-labelledby="sec-route">
          <h2 id="sec-route">Route</h2>
          <StationPicker label="From" value={route.from} otherId={route.to.id} search={search} onChange={(st) => setRoute(st, route.to)} />
          <div className="pt-swap">
            <button type="button" className="pt-secondary" onClick={() => setRoute(route.to, route.from)} aria-label="Swap From and To">⇅ Swap</button>
          </div>
          <StationPicker label="To" value={route.to} otherId={route.from.id} search={search} onChange={(st) => setRoute(route.from, st)} />
        </section>

        <section aria-labelledby="sec-walk">
          <h2 id="sec-walk">Walking to the station</h2>
          <NumberField label="Usual walk to the platform" value={s.walkMinutes} range={SettingsLimits.WALK_MINUTES} unit="min" onChange={(v) => update({ walkMinutes: v })} />
          <NumberField label="Extra margin" value={s.bufferMinutes} range={SettingsLimits.BUFFER_MINUTES} unit="min" onChange={(v) => update({ bufferMinutes: v })} />
          <TrackWalks s={s} knownTracks={knownTracks} update={update} />
          <Toggle label="Longer walk in heavy snow or sleet" checked={s.badWeatherWalkEnabled} onChange={(v) => update({ badWeatherWalkEnabled: v })} />
          {s.badWeatherWalkEnabled && (
            <NumberField label="Walk in bad weather" value={s.badWeatherWalkMinutes} range={SettingsLimits.WALK_MINUTES} unit="min" onChange={(v) => update({ badWeatherWalkMinutes: v })} />
          )}
        </section>

        <section aria-labelledby="sec-trains">
          <h2 id="sec-trains">Trains</h2>
          <Toggle label="Include Flytoget" hint="Airport Express needs its own ticket." checked={s.includeAirportExpress} onChange={(v) => update({ includeAirportExpress: v })} />
          <Toggle label="Include replacement buses" checked={s.includeReplacementBus} onChange={(v) => update({ includeReplacementBus: v })} />
        </section>

        <section aria-labelledby="sec-display">
          <h2 id="sec-display">Display</h2>
          <Toggle label="Keep the screen on" hint={wakeHint(wakeStatus)} checked={s.keepScreenOn} onChange={(v) => update({ keepScreenOn: v })} />
          <Toggle label="Dim at night" checked={s.dimEnabled} onChange={(v) => update({ dimEnabled: v })} />
          {s.dimEnabled && (
            <div className="pt-pair">
              <TimeField label="From" value={s.dimStartMinute} onChange={(m) => update({ dimStartMinute: m })} />
              <TimeField label="Until" value={s.dimEndMinute} onChange={(m) => update({ dimEndMinute: m })} />
            </div>
          )}
          <Toggle label="Reduce motion" hint="Less animation; also follows the device setting." checked={s.motion === 'REDUCED'} onChange={(v) => update({ motion: v ? 'REDUCED' : 'FULL' })} />
          <Toggle label="Shift the picture slightly over time" hint="Protects always-on screens from burn-in." checked={s.burnInShift} onChange={(v) => update({ burnInShift: v })} />
        </section>

        <section aria-labelledby="sec-data">
          <h2 id="sec-data">Data</h2>
          <Toggle label="Demo mode" hint="Sample trains, labelled “Demo data”. Not live." checked={s.dataMode === 'DEMO'} onChange={(v) => update({ dataMode: v ? 'DEMO' : 'LIVE' })} />
          <div className="pt-field">
            <span>Reset walking, train and display settings</span>
            <button type="button" className="pt-secondary" onClick={() => onSettings(
              // The built-in track 6 walk is Drammen's; other stations start without track walks.
              route.from.id === DEFAULT_ROUTE.from.id ? DEFAULT_SETTINGS : { ...DEFAULT_SETTINGS, trackWalkMinutes: {}, nearHomeTrack: null },
            )}>Reset</button>
          </div>
        </section>

        <footer className="pt-hint">
          Open settings by holding anywhere on the clock for 2 seconds, or press S. Departures from Entur, weather from MET Norway.
        </footer>
      </div>
    </div>
  );
}
