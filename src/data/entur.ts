import { deriveStatus, type Departure } from '../core/departure.ts';
import { ProviderFormatError } from './errors.ts';
import { arr, bool, instant, isObject, obj, str, type JsonObject } from './json.ts';

/**
 * Entur Journey Planner v3 query: departures from the origin stop place, each with the service
 * journey's remaining calls, so we can check it actually stops (and allows alighting) at the
 * destination after the origin. Field names follow the published schema (EstimatedCall,
 * serviceJourneyEstimatedCalls, StopPlace) and were run against the live API.
 *
 * Two lists: trains only (estimatedCalls), and the nearest departures of every kind (nearby). A station that is
 * also a busy metro, tram and bus stop (Nationaltheatret: 4 trains in 40 departures) would otherwise fill the
 * request with buses and leave one train for the card and none for "After that". Rail replacement buses are
 * buses, so they come from the second list, which covers the next hour or so even at such a stop.
 */
export const DEPARTURES_QUERY = `
query Departures($id: String!, $start: DateTime!, $range: Int!, $n: Int!) {
  stopPlace(id: $id) {
    id
    name
    estimatedCalls(startTime: $start, timeRange: $range, numberOfDepartures: $n,
                   arrivalDeparture: departures, includeCancelledTrips: true, whiteListedModes: [rail]) { ...call }
    nearby: estimatedCalls(startTime: $start, timeRange: $range, numberOfDepartures: $n,
                   arrivalDeparture: departures, includeCancelledTrips: true) { ...call }
  }
}
fragment call on EstimatedCall {
  aimedDepartureTime
  expectedDepartureTime
  realtime
  cancellation
  predictionInaccurate
  forBoarding
  date
  quay { id publicCode name }
  scheduledQuay { id publicCode name }
  destinationDisplay { frontText }
  situations { id summary { value language } description { value language } }
  serviceJourney {
    id
    transportSubmode
    line { id publicCode name transportMode transportSubmode operator { id name } }
  }
  serviceJourneyEstimatedCalls {
    next {
      forAlighting
      cancellation
      quay { id stopPlace { id parent { id } } }
    }
  }
}`.trim();

export interface EnturResult {
  stopPlaceName: string | null;
  departures: Departure[];
  /** Calls dropped because they do not serve the destination, are not boardable, or are not trains/rail buses. */
  ignored: number;
}

export class EnturFormatError extends ProviderFormatError {
  override name = 'EnturFormatError';
}

export function parseDepartures(root: unknown, destinationStopIds: ReadonlySet<string>): EnturResult {
  if (!isObject(root)) throw new EnturFormatError('Expected a JSON object');
  const errors = arr(root, 'errors');
  if (errors && errors.length > 0) {
    const first = errors[0];
    throw new EnturFormatError((isObject(first) && str(first, 'message')) || 'GraphQL error');
  }
  const data = obj(root, 'data');
  if (!data) throw new EnturFormatError('Missing data');
  const stop = obj(data, 'stopPlace');
  if (!stop) throw new EnturFormatError('Stop place not found');
  const calls = arr(stop, 'estimatedCalls');
  if (!calls) throw new EnturFormatError('Missing estimatedCalls');
  // The trains, then the nearest departures of every kind (for rail replacement buses); a train in both is kept once.
  const all = [...calls, ...(arr(stop, 'nearby') ?? [])];
  let ignored = 0;
  const departures: Departure[] = [];
  const seen = new Set<string>();
  for (const el of all) {
    const d = isObject(el) ? parseCall(el, destinationStopIds) : null;
    if (d === null) ignored++;
    else if (!seen.has(d.id)) { seen.add(d.id); departures.push(d); }
  }
  return { stopPlaceName: str(stop, 'name'), departures, ignored };
}

export function parseCall(c: JsonObject, dest: ReadonlySet<string>): Departure | null {
  if (bool(c, 'forBoarding') === false) return null;
  const sj = obj(c, 'serviceJourney');
  if (!sj) return null;
  const line = obj(sj, 'line');
  const mode = line && str(line, 'transportMode');
  const submode = str(sj, 'transportSubmode') ?? (line && str(line, 'transportSubmode'));
  const replacementBus = mode === 'bus' && submode === 'railReplacementBus';
  if (mode !== 'rail' && !replacementBus) return null;

  // Must call at the destination later in the journey, with alighting allowed.
  const next = obj(c, 'serviceJourneyEstimatedCalls');
  const nextCalls = next && arr(next, 'next');
  if (!nextCalls) return null;
  const destCall = nextCalls.filter(isObject).find((n) => {
    const quay = obj(n, 'quay');
    const sp = quay && obj(quay, 'stopPlace');
    const parent = sp && obj(sp, 'parent');
    const ids = [sp && str(sp, 'id'), parent && str(parent, 'id')];
    return ids.some((id) => id !== null && dest.has(id));
  });
  if (!destCall) return null;
  if (bool(destCall, 'forAlighting') === false) return null;

  const journeyId = str(sj, 'id');
  const aimed = instant(c, 'aimedDepartureTime');
  if (journeyId === null || aimed === null) return null;
  const expected = bool(c, 'realtime') === true ? instant(c, 'expectedDepartureTime') : null;
  const callCancelled = bool(c, 'cancellation') === true;
  const destCancelled = bool(destCall, 'cancellation') === true;
  const cancelled = callCancelled || destCancelled;
  const inaccurate = bool(c, 'predictionInaccurate') === true;
  const quay = obj(c, 'quay');
  const scheduledQuay = obj(c, 'scheduledQuay');
  const operator = line && obj(line, 'operator');
  const operatorName = (operator && str(operator, 'name')) ?? '';
  const publicCode = (line && str(line, 'publicCode')) ?? '';
  // Flytoget (the airport express) needs its own ticket, so it is never offered.
  if (submode === 'airportLinkRail' || /flytoget/i.test(operatorName) || /^fly/i.test(publicCode)) return null;

  const notices = (arr(c, 'situations') ?? []).filter(isObject).map(situationText).filter((t): t is string => t !== null);
  if (destCancelled && !callCancelled) notices.unshift('This departure does not stop at the destination today.');
  const boarding = replacementBus
    ? [quay && str(quay, 'name'), quay && str(quay, 'publicCode') ? `stop ${str(quay, 'publicCode')}` : null]
        .filter((x): x is string => !!x).join(', ') || null
    : null;
  const destinationDisplay = obj(c, 'destinationDisplay');
  const nonBlank = (s: string | null) => (s !== null && s.trim() !== '' ? s : null);

  return {
    id: `${journeyId}|${str(c, 'date') ?? ''}|${new Date(aimed).toISOString()}`,
    line: publicCode.trim() !== '' ? publicCode : replacementBus ? 'Bus' : (line && str(line, 'name')) ?? '',
    destination: (destinationDisplay && str(destinationDisplay, 'frontText')) ?? (line && str(line, 'name')) ?? '',
    scheduled: aimed,
    expected,
    track: nonBlank(quay && str(quay, 'publicCode')),
    scheduledTrack: nonBlank(scheduledQuay && str(scheduledQuay, 'publicCode')),
    cancelled,
    replacementBus,
    status: deriveStatus(cancelled, replacementBus, inaccurate, aimed, expected),
    length: null, // not supplied by Entur; never inferred from the line code
    notices: [...new Set(notices)],
    boardingLocation: boarding,
  };
}

/** A situation's English summary (or description), falling back to the first language given. */
function situationText(s: JsonObject): string | null {
  const pick = (items: readonly unknown[] | null) => {
    const list = (items ?? []).filter(isObject);
    const en = list.find((it) => str(it, 'language')?.startsWith('en'));
    const value = str(en ?? list[0] ?? {}, 'value')?.trim();
    return value ? value : null;
  };
  return pick(arr(s, 'summary')) ?? pick(arr(s, 'description'));
}

/** The tracks (quays) of a stop place: their public codes. */
export const TRACKS_QUERY = `
query Tracks($id: String!) {
  stopPlace(id: $id) { quays { publicCode } }
}`;

/** "1", "2", … "10" in natural order; quays without a public code (bus stops and the like) are left out. */
export function parseTracks(root: unknown): string[] {
  const data = isObject(root) ? obj(root, 'data') : null;
  const sp = data ? obj(data, 'stopPlace') : null;
  const quays = sp ? arr(sp, 'quays') ?? [] : [];
  const codes = new Set<string>();
  for (const q of quays) {
    const code = isObject(q) ? str(q, 'publicCode')?.trim() : undefined;
    if (code) codes.add(code);
  }
  return [...codes].sort((a, b) => a.localeCompare(b, 'no', { numeric: true }));
}
