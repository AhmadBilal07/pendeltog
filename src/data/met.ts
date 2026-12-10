import type { SolarDay } from '../core/solar.ts';
import { Oslo, type Instant, type LocalDate } from '../core/time.ts';
import type { WeatherFeed, WeatherForecast } from '../core/weather.ts';
import { ProviderFormatError } from './errors.ts';
import { arr, instant, isObject, num, obj, str } from './json.ts';

export class MetFormatError extends ProviderFormatError {
  override name = 'MetFormatError';
}

/** Parses MET Norway Locationforecast 2.0 "compact" GeoJSON. */
export function parseForecast(root: unknown, fetchedAt: Instant, expires: Instant | null, lastModified: string | null): WeatherFeed {
  const props = isObject(root) ? obj(root, 'properties') : null;
  if (!props) throw new MetFormatError('Missing properties');
  const series = arr(props, 'timeseries');
  if (!series) throw new MetFormatError('Missing timeseries');
  const steps: WeatherForecast[] = [];
  for (const el of series) {
    if (!isObject(el)) continue;
    const time = instant(el, 'time');
    const data = obj(el, 'data');
    if (time === null || !data) continue;
    const inst = obj(data, 'instant');
    const details = inst && obj(inst, 'details');
    const n1 = obj(data, 'next_1_hours');
    const n6 = obj(data, 'next_6_hours');
    const symbol = (o: typeof n1) => {
      const summary = o && obj(o, 'summary');
      return summary && str(summary, 'symbol_code');
    };
    const n1details = n1 && obj(n1, 'details');
    steps.push({
      time,
      temperatureC: details && num(details, 'air_temperature'),
      windSpeedMs: details && num(details, 'wind_speed'),
      cloudAreaFraction: details && num(details, 'cloud_area_fraction'),
      symbolCode: symbol(n1) ?? symbol(n6),
      precipitationNextHourMm: n1details && num(n1details, 'precipitation_amount'),
    });
  }
  if (steps.length === 0) throw new MetFormatError('Empty timeseries');
  const meta = obj(props, 'meta');
  return { steps, updatedAt: meta && instant(meta, 'updated_at'), fetchedAt, expires, lastModified };
}

/** Parses MET Sunrise 3.0 "/sun". Returns null for polar day/night (sunrise or sunset missing). */
export function parseSun(root: unknown, date: LocalDate): SolarDay | null {
  const props = isObject(root) ? obj(root, 'properties') : null;
  if (!props) throw new MetFormatError('Missing properties');
  const sunrise = obj(props, 'sunrise');
  const sunset = obj(props, 'sunset');
  const rise = sunrise && instant(sunrise, 'time');
  const set = sunset && instant(sunset, 'time');
  if (rise == null || set == null) return null;
  return { date, sunriseMinute: Oslo.minuteOfDay(rise), sunsetMinute: Oslo.minuteOfDay(set), source: 'MET' };
}
