import { useEffect, useId, useRef, useState } from 'react';
import type { Station } from '../core/route.ts';
import { HttpStatusError, toRefreshFailure } from '../data/errors.ts';
import type { StationHit, StationSearch } from '../data/stations.ts';

interface Props {
  label: string;
  value: Station;
  /** The other end of the route: it cannot be picked here too. */
  otherId: string;
  search: StationSearch;
  onChange: (station: Station) => void;
}

const DEBOUNCE_MS = 250;

function currentPosition(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) reject(new Error(NO_GEOLOCATION));
    else navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: false, timeout: 15_000, maximumAge: 10 * 60_000 });
  });
}

/** Geolocation errors (codes 1-3, also on browsers without the GeolocationPositionError class) or a search failure. */
function locationError(e: unknown): string {
  const code = !(e instanceof HttpStatusError) && typeof e === 'object' && e !== null && 'code' in e ? e.code : null;
  if (code === 1) return 'Location is turned off for this app. Allow it in the browser settings, or search by name.';
  if (code === 3) return 'Finding your location took too long. Try again, or search by name.';
  if (code === 2) return 'Your location is not available right now. Search by name instead.';
  if (e instanceof Error && e.message === NO_GEOLOCATION) return NO_GEOLOCATION;
  return `Nearest station unavailable: ${toRefreshFailure(e).message}`;
}

const NO_GEOLOCATION = 'This device cannot share its location. Search by name instead.';

const describe = (h: StationHit) => [h.area, h.distanceKm !== undefined ? `${h.distanceKm.toFixed(1)} km` : ''].filter(Boolean).join(' · ');

/** A searchable station field (combobox): type a name, pick with touch, mouse or arrow keys and Enter. */
export function StationPicker({ label, value, otherId, search, onChange }: Props) {
  const id = useId();
  const [query, setQuery] = useState<string | null>(null); // null: not editing, the chosen station is shown
  const [hits, setHits] = useState<StationHit[]>([]);
  const [active, setActive] = useState(0);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const request = useRef(0);
  const input = useRef<HTMLInputElement>(null);

  // Search as the user types, after a short pause; an older answer never replaces a newer one.
  useEffect(() => {
    const text = query?.trim() ?? '';
    if (text.length < 2) {
      request.current++; // a search still on its way is for text that is no longer there: drop its answer
      setHits([]);
      setStatus('');
      return;
    }
    const mine = ++request.current;
    const t = setTimeout(() => {
      search.search(text).then(
        (found) => {
          if (mine !== request.current) return;
          setHits(found);
          setActive(0);
          setStatus(found.length ? '' : `No train station matches “${text}”`);
        },
        (e) => {
          if (mine === request.current) setStatus(`Search unavailable: ${toRefreshFailure(e).message}`);
        },
      );
    }, DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [query, search]);

  function choose(h: Station) {
    if (h.id === otherId) {
      setStatus('That is already the other end of the route. Use ⇅ to swap.');
      return;
    }
    request.current++;
    setQuery(null);
    setHits([]);
    setStatus('');
    onChange({ id: h.id, name: h.name, lat: h.lat, lon: h.lon });
  }

  async function chooseNearest() {
    setBusy(true);
    setStatus('Finding your location…');
    try {
      const pos = await currentPosition();
      setStatus('Finding the nearest station…');
      const near = (await search.nearest(pos.coords.latitude, pos.coords.longitude)).filter((h) => h.id !== otherId);
      const first = near[0];
      if (!first) {
        setStatus('No train station within 50 km.');
        return;
      }
      choose(first);
      setStatus(`Nearest: ${first.name}${first.distanceKm !== undefined ? `, ${first.distanceKm.toFixed(1)} km away` : ''}`);
    } catch (e) {
      setStatus(locationError(e));
    } finally {
      setBusy(false);
    }
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown' && hits.length) {
      e.preventDefault();
      setActive((a) => (a + 1) % hits.length);
    } else if (e.key === 'ArrowUp' && hits.length) {
      e.preventDefault();
      setActive((a) => (a - 1 + hits.length) % hits.length);
    } else if (e.key === 'Enter' && hits[active]) {
      e.preventDefault();
      choose(hits[active]);
    } else if (e.key === 'Escape' && query !== null) {
      e.preventDefault();
      e.stopPropagation(); // close the list, not the whole settings screen
      setQuery(null);
    }
  }

  const open = query !== null && hits.length > 0;
  return (
    <div className="pt-station">
      <label htmlFor={`${id}-input`}>{label}</label>
      <div className="pt-station-row">
        <div className="pt-combo">
          <input
            ref={input}
            id={`${id}-input`}
            type="text"
            role="combobox"
            aria-expanded={open}
            aria-controls={`${id}-list`}
            aria-autocomplete="list"
            aria-activedescendant={open ? `${id}-opt-${active}` : undefined}
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="search"
            placeholder="Search for a station"
            value={query ?? value.name}
            onFocus={(e) => {
              if (query === null) setQuery('');
              requestAnimationFrame(() => e.target.select());
            }}
            onChange={(e) => setQuery(e.target.value)}
            onBlur={() => {
              setQuery(null);
              setHits([]);
            }}
            onKeyDown={onKeyDown}
          />
          <button
            type="button"
            className={`pt-locate${busy ? ' pt-busy' : ''}`}
            // mousedown keeps focus off the input, so its list does not flash open
            onMouseDown={(e) => e.preventDefault()}
            onClick={chooseNearest}
            disabled={busy}
            aria-label={busy ? `Finding the nearest ${label} station` : `Use nearest station as ${label}`}
            title="Use my location"
          >
            <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <circle cx="12" cy="12" r="7" />
              <circle cx="12" cy="12" r="2.6" fill="currentColor" stroke="none" />
              <path d="M12 2v3M12 19v3M2 12h3M19 12h3" />
            </svg>
          </button>
          {open && (
            <ul className="pt-combo-list" id={`${id}-list`} role="listbox" aria-label={`${label} stations`}>
              {hits.map((h, i) => (
                <li
                  key={h.id}
                  id={`${id}-opt-${i}`}
                  role="option"
                  aria-selected={i === active}
                  className={h.id === otherId ? 'pt-disabled' : undefined}
                  // mousedown, not click: it runs before the input's blur closes the list
                  onMouseDown={(e) => {
                    e.preventDefault();
                    choose(h);
                  }}
                  onMouseEnter={() => setActive(i)}
                >
                  <span>{h.name}</span>
                  <span className="pt-muted">{describe(h)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      <p className="pt-hint" role="status" aria-live="polite">{status}</p>
    </div>
  );
}
