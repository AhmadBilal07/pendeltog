import type { MoonView } from '../core/moon.ts';
import type { DayLight } from '../core/solar.ts';
import type { TravelDirection } from '../core/route.ts';
/**
 * Everything the scene renders, already formatted. Built once a second by buildDisplayState and handed
 * to bridge.js as is (window.TrainClock.apply). The scene holds no business logic, so this object is the
 * unit-testable contract; its field names are the ones bridge.js reads.
 */

export type TagKind = '' | 'alert';
export type RowTone = 'late' | 'muted';
export type Motion = 'full' | 'reduced';
/** What the decorative train is doing: crossing the scene, parked for a cancelled train, or away (no trains soon). */
/** 'stopped': no internet, the train halts where it is until the connection is back. */
export type TrainScene = 'running' | 'stopped' | 'cancelled' | 'idle';
export type Vehicle = 'train' | 'bus';
export type TrainLengthView = 'short' | 'normal' | 'unknown';

export interface Tag { text: string; kind: TagKind }

export interface WeatherView { kind: string; temp: string; condition: string; detail: string }

export interface CardView {
  label: string;
  /** Departure time, as expected (delays included): "11:47", or "—" when there is none. */
  time: string;
  /** "AM" or "PM"; empty with "—". */
  period: string;
  info: string;
  /** Present only when the train is delayed. */
  delay?: string;
  track: string;
  leave: string;
  leaveUrgent: boolean;
  a11y: string;
  tags: Tag[];
}

/** A row of the "After that" box: departure time ("12:25", "PM"), line ("RE10") and track ("Track 3"). */
export interface FollowingLine { time: string; period: string; line: string; delay: string; right: string }

export interface BoardRow {
  time: string;
  line: string;
  dest: string;
  status: string;
  statusClass: RowTone;
  track: string;
  cancelled: boolean;
  /** The train on the main screen's card: highlighted. */
  next: boolean;
}

export interface BoardView {
  open: boolean;
  /** The route, from the chosen stations: "Drammen → Oslo S". */
  title: string;
  timerLabel: string;
  timerFraction: number;
  featureLabel: string;
  featureTime: string;
  featureDetails: string;
  /** "+4 min" when the next train is late (shown in red), else ''. */
  featureDelay: string;
  /** "Track 3", above the leave text. */
  featureTrack: string;
  featureLeave: string;
  featureLeaveUrgent: boolean;
  progress: number;
  footer: string;
  rowsEmpty: string;
  notices: string[];
  rows: BoardRow[];
}

export interface EnvView {
  dim: boolean;
  motion: Motion;
  fps: number;
  density: number;
  trainLength: TrainLengthView;
  vehicle: Vehicle;
  scene: TrainScene;
  delayFlag: number;
  /** 'ltr': the train runs left to right (eastbound); 'rtl': right to left (westbound). */
  direction: TravelDirection;
  /** Burn-in shift of the overlay text, in canvas-width percent: [x, y]. */
  shift: [number, number];
}

export interface DisplayState {
  lightMinute: number;
  monthFraction: number;
  /** Sunrise and sunset as local minutes of the day. Present only when known. */
  /** The day's light phases and how dark the night gets (see dayLight). */
  light: DayLight;
  /** The real moon over the From station: position in the sky and phase (see moonView). */
  moon: MoonView;
  date: string;
  clock: { time: string; period: string };
  weather: WeatherView;
  card: CardView;
  following: FollowingLine[];
  followingEmpty: string;
  board: BoardView;
  env: EnvView;
}
