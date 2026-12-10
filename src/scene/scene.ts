/**
 * The app's connection to the animated scene. The scene (prototype + bridge.js) is loaded by
 * index.html before this module runs, so window.TrainClock already exists here.
 */

type Listener = (message: SceneMessage) => void;
const listeners = new Set<Listener>();

/** Installs the receiver for messages from the scene. Call once, before anything is pushed. */
export function connectScene(): void {
  window.TrainClockNative = {
    postMessage(message) {
      listeners.forEach((l) => l(message));
    },
  };
}

/** Subscribes to scene messages; returns the unsubscribe function. */
export function onSceneMessage(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Sends one display state to the scene. All text in it is written with textContent by bridge.js. */
export function pushState(state: unknown): void {
  window.TrainClock?.apply(state);
}

export function setSceneMode(mode: 'display' | 'preview'): void {
  window.TrainClock?.setMode(mode);
}
