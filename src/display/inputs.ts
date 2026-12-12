import type { TravelDirection } from '../core/route.ts';
import type { DepartureFeed } from '../core/departure.ts';
import type { AppSettings } from '../core/settings.ts';
import type { SolarDay } from '../core/solar.ts';
import { SECOND, type Instant } from '../core/time.ts';
import type { WeatherFeed } from '../core/weather.ts';

export interface BoardState {
  open: boolean;
  closesAt: Instant | null;
}

export const BOARD_CLOSED: BoardState = { open: false, closesAt: null };
/** The departure board closes by itself after this long without a touch. */
export const BOARD_TIMEOUT = 20 * SECOND;

/** Everything buildDisplayState needs, captured at one instant. */
export interface DisplayInputs {
  now: Instant;
  departures: DepartureFeed | null;
  /** Set when the latest departure refresh failed (the feed may still hold older data). */
  departureError: string | null;
  weather: WeatherFeed | null;
  solar: SolarDay | null;
  /** Where the light is for (the From station): how dark the night gets, midnight sun. */
  place: { lat: number; lon: number };
  settings: AppSettings;
  board: BoardState;
  /** Short name of the station the trains leave from, as in the board title ("Drammen"). */
  originName: string;
  /** Short name of the destination, as shown on the card ("Oslo S"). */
  destinationName: string;
  /** Which way the scene's train runs, from the route (see travelDirection). */
  travelDirection: TravelDirection;
  systemReducedMotion: boolean;
  /** False when the device says it has no network. Optional: assumed online. */
  online?: boolean;
}
