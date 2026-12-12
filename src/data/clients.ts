import type { SolarDay } from '../core/solar.ts';
import { Oslo, type Duration, type Instant, type LocalDate } from '../core/time.ts';
import type { WeatherFeed } from '../core/weather.ts';
import { DEPARTURES_QUERY, parseDepartures, parseTracks, TRACKS_QUERY, type EnturResult } from './entur.ts';
import { httpDate } from './errors.ts';
import { fetchJson, type Fetch } from './http.ts';
import { parseForecast, parseSun } from './met.ts';

/** Entur Journey Planner v3 (GraphQL). */
export class EnturClient {
  constructor(private readonly fetchFn: Fetch, private readonly url: string, private readonly clientName: string) {}

  async departures(originId: string, destinationIds: ReadonlySet<string>, start: Instant, range: Duration, count: number, now: Instant): Promise<EnturResult> {
    const body = JSON.stringify({
      query: DEPARTURES_QUERY,
      variables: { id: originId, start: new Date(start).toISOString(), range: Math.floor(range / 1000), n: count },
    });
    const { json } = await fetchJson(this.fetchFn, this.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'ET-Client-Name': this.clientName },
      body,
    }, 'Entur', now);
    return parseDepartures(json, destinationIds);
  }

  /** The station's tracks ("1" … "6"), from Entur's stop place register. */
  async tracks(stopPlaceId: string, now: Instant): Promise<string[]> {
    const { json } = await fetchJson(this.fetchFn, this.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'ET-Client-Name': this.clientName },
      body: JSON.stringify({ query: TRACKS_QUERY, variables: { id: stopPlaceId } }),
    }, 'Entur', now);
    return parseTracks(json);
  }
}

/** At most 4 decimals, as MET's terms of service ask (about 10 m). */
const coord = (v: number) => v.toFixed(4);

/**
 * MET Norway Locationforecast 2.0 and Sunrise 3.0. Browsers cannot set a User-Agent, so MET identifies the
 * app by its Origin. No conditional headers are sent: MET's CORS rules allow none, and the browser's own HTTP
 * cache already honours Expires and revalidates with If-Modified-Since.
 */
export class MetClient {
  constructor(private readonly fetchFn: Fetch, private readonly baseUrl: string) {}

  async forecast(lat: number, lon: number, now: Instant): Promise<WeatherFeed> {
    const url = `${this.baseUrl}/weatherapi/locationforecast/2.0/compact?lat=${coord(lat)}&lon=${coord(lon)}`;
    const { json, headers } = await fetchJson(this.fetchFn, url, { method: 'GET' }, 'MET', now);
    return parseForecast(json, now, httpDate(headers.get('Expires')), headers.get('Last-Modified'));
  }

  async sun(lat: number, lon: number, date: LocalDate, now: Instant): Promise<SolarDay | null> {
    const offset = encodeURIComponent(Oslo.offsetId(date));
    const url = `${this.baseUrl}/weatherapi/sunrise/3.0/sun?lat=${coord(lat)}&lon=${coord(lon)}&date=${date}&offset=${offset}`;
    const { json } = await fetchJson(this.fetchFn, url, { method: 'GET' }, 'MET Sunrise', now);
    return parseSun(json, date);
  }
}
