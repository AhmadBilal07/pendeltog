import { delayMinutes, effective } from '../core/departure.ts';
import { moonView } from '../core/moon.ts';
import { plan as makePlan } from '../core/planner.ts';
import { monthFraction } from '../core/season.ts';
import { plannerFor } from '../core/settings.ts';
import { dayLight, sunPath } from '../core/solar.ts';
import { MINUTE, Oslo } from '../core/time.ts';
import { currentForecast, degrees, WEATHER_KINDS, weatherDetail, weatherKind, type WeatherForecast, type WeatherKind } from '../core/weather.ts';
import { buildBoard } from './board.ts';
import { buildCard } from './card.ts';
import { buildEnv } from './env.ts';
import { lineName, trackShort } from './format.ts';
import type { DisplayInputs } from './inputs.ts';
import type { DisplayState, WeatherView } from './state.ts';

/**
 * Turns the app's state at one instant into everything the screen shows: one pure function, so the
 * whole display is unit-testable without a browser.
 */
export function buildDisplayState(i: DisplayInputs): DisplayState {
  const now = i.now;
  const s = i.settings;
  const forecast = i.weather ? currentForecast(i.weather, now) : null;
  const kind = forecast ? weatherKind(forecast.symbolCode, forecast.cloudAreaFraction, forecast.precipitationNextHourMm) : null;
  const planner = plannerFor(s, kind);
  const feed = i.departures;
  const plan = feed ? makePlan(feed.departures, now, planner) : null;
  const stale = feed !== null && !feed.demo && now - feed.fetchedAt > s.staleAfterMinutes * MINUTE;
  // No internet: the device says so, or the departures have not been refreshed for a while.
  const offline = i.online === false || stale;
  const [time, period] = Oslo.clockParts(now);
  const minute = Oslo.minuteOfDay(now);

  return {
    lightMinute: minute,
    monthFraction: monthFraction(now),
    light: dayLight(i.solar, sunPath(Oslo.date(now), i.place.lat, i.place.lon)),
    moon: moonView(now, i.place.lat, i.place.lon),
    date: Oslo.dateLine(now),
    clock: { time, period },
    weather: weatherView(forecast, kind),
    card: buildCard(plan, feed, i.departureError, offline, i.destinationName),
    following: (plan?.following ?? []).map((d) => {
      // The time it actually leaves (delayed if late), with the delay in red right after it: "12:36 PM (+2 min)".
      const [t, p] = Oslo.clockParts(effective(d));
      return { time: t, period: p, line: lineName(d), delay: delayMinutes(d) > 0 ? `(+${delayMinutes(d)} min)` : '', right: trackShort(d) };
    }),
    followingEmpty: offline ? 'No internet' : feed === null ? 'Waiting for departures' : 'No later departures',
    board: buildBoard(i, plan, feed, stale, planner),
    env: buildEnv(s, minute, now, plan, i.systemReducedMotion, i.travelDirection, offline),
  };
}

function weatherView(f: WeatherForecast | null, kind: WeatherKind | null): WeatherView {
  if (f === null || kind === null) return { kind: WEATHER_KINDS.CLEAR.js, temp: '—', condition: 'Weather unavailable', detail: '' };
  return {
    kind: WEATHER_KINDS[kind].js,
    temp: f.temperatureC !== null ? degrees(f.temperatureC) : '—',
    condition: WEATHER_KINDS[kind].label,
    detail: weatherDetail(f, kind),
  };
}
