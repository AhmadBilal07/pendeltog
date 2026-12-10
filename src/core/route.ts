/** A train station, as Entur's stop place register (NSR) and station search describe it. */
export interface Station {
  /** Entur stop place ID, e.g. "NSR:StopPlace:59952". */
  id: string;
  /** Full name, e.g. "Drammen stasjon". */
  name: string;
  lat: number;
  lon: number;
}

/** Where the user travels from and to. Weather and daylight are for the From station. */
export interface Route {
  from: Station;
  to: Station;
}

/**
 * Drammen → Oslo S, the commute Pendeltog was designed for; used until the user picks a route.
 * 59952 is Drammen's main stop place (rail and bus), as station search returns it; it gives the same
 * departures as the rail-only child 11 (checked against the live API).
 */
export const DEFAULT_ROUTE: Route = {
  from: { id: 'NSR:StopPlace:59952', name: 'Drammen stasjon', lat: 59.74, lon: 10.2045 },
  to: { id: 'NSR:StopPlace:59872', name: 'Oslo S', lat: 59.9111, lon: 10.7528 },
};

/** Short name for the card: "Drammen stasjon" -> "Drammen", "Oslo S" stays. */
export function shortName(station: Station): string {
  return station.name.replace(/\s+(stasjon|holdeplass)$/i, '').trim() || station.name;
}

/** Loose name match, used to check that a stop place ID returns the station the user picked. */
export function sameStationName(a: string, b: string): boolean {
  const norm = (s: string) => s.toLowerCase().replace(/\s+(stasjon|holdeplass)$/, '').trim();
  const x = norm(a);
  const y = norm(b);
  return x !== '' && y !== '' && (x === y || x.includes(y) || y.includes(x));
}

/** Storage key part for data that belongs to one route (departures). */
export const routeKey = (r: Route) => `${r.from.id}>${r.to.id}`;
