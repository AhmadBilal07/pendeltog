/**
 * The animated scene (design/prototype-v5.6.html + src/scene/bridge.js) runs as classic scripts in
 * index.html, before the app module. These are the only two globals the app and the scene share.
 */

/** The scene's API: the app pushes a display state once a second. */
interface TrainClockScene {
  apply(state: unknown): void;
  setMode(mode: 'display' | 'preview'): void;
}

/** Messages the scene sends to the app (taps, long-press, preview exit, readiness). */
type SceneMessage = 'ready' | 'painted' | 'onCardTapped' | 'onBoardClose' | 'onBoardInteraction' | 'openSettings' | 'exitPreview';

interface Window {
  TrainClock?: TrainClockScene;
  TrainClockNative?: { postMessage(message: SceneMessage): void };
}
