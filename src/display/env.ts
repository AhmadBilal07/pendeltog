import { delayMinutes, effective } from '../core/departure.ts';
import type { Plan } from '../core/planner.ts';
import type { TravelDirection } from '../core/route.ts';
import { clamp, isDimmed, SettingsLimits, type AppSettings } from '../core/settings.ts';
import { MINUTE, type Instant } from '../core/time.ts';
import type { EnvView, TrainScene } from './state.ts';

/** The train runs while a departure is due within this long; otherwise it rests. */
const SCENE_LEAD = 30 * MINUTE;

/** Scene settings: dimming, motion, frame rate, which vehicle to draw, and the burn-in shift (always on: too small to see). */
export function buildEnv(s: AppSettings, minuteOfDay: number, now: Instant, plan: Plan | null, systemReducedMotion: boolean, direction: TravelDirection = 'ltr', offline = false): EnvView {
  const primary = plan?.primary ?? null;
  const shift = burnInOffset(now);
  return {
    dim: isDimmed(s, minuteOfDay),
    // Only the device's own reduce-motion setting calms the scene (an old saved 'REDUCED' is ignored).
    motion: systemReducedMotion ? 'reduced' : 'full',
    fps: clamp(s.maxFps, SettingsLimits.FPS),
    density: clamp(s.particleDensity, SettingsLimits.DENSITY),
    trainLength: primary?.length === 'SHORT' ? 'short' : primary?.length === 'NORMAL' ? 'normal' : 'unknown',
    vehicle: primary?.replacementBus ? 'bus' : 'train',
    scene: offline && scene(plan, now) === 'running' ? 'stopped' : scene(plan, now),
    delayFlag: primary && plan && plan.kind !== 'NONE' && !primary.replacementBus ? delayMinutes(primary) : 0,
    direction,
    shift,
  };
}

/**
 * The train runs while a departure is due within SCENE_LEAD; with none (after the last train of the day) it
 * rests until SCENE_LEAD before the first one. If the very next departure is cancelled, it stands parked.
 */
function scene(plan: Plan | null, now: Instant): TrainScene {
  if (plan === null) return 'running'; // no data yet: keep the scene alive
  let next = plan.primary;
  for (const d of plan.board) if (next === null || effective(d) < effective(next)) next = d;
  if (next === null || effective(next) - now > SCENE_LEAD) return 'idle';
  return next.cancelled ? 'cancelled' : 'running';
}

/** Subtle periodic shift of overlay text (in canvas-width percent) to spread OLED wear. */
const BURN_IN_OFFSETS: [number, number][] = [
  [0, 0], [0.18, 0], [0.18, 0.12], [0, 0.12], [-0.18, 0.12],
  [-0.18, 0], [-0.18, -0.12], [0, -0.12], [0.18, -0.12],
];
const BURN_IN_PERIOD_SECONDS = 3 * 60;

export function burnInOffset(now: Instant): [number, number] {
  const step = Math.floor(Math.floor(now / 1000) / BURN_IN_PERIOD_SECONDS) % BURN_IN_OFFSETS.length;
  return BURN_IN_OFFSETS[step]!;
}
