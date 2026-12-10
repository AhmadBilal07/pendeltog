import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './ui/App.tsx';
import { DisplayController } from './app/controller.ts';
import { connectScene, onSceneMessage, setSceneMode } from './scene/scene.ts';
import './ui/app.css';

connectScene();

// One display state a second while the page is visible; nothing runs while it is hidden
// (screen off, another tab or app in front), which saves battery.
const display = new DisplayController();
const followVisibility = () => (document.visibilityState === 'visible' ? display.start() : display.stop());
document.addEventListener('visibilitychange', followVisibility);
followVisibility();

// The original prototype controls (simulated data) open with ?preview, for checking weather,
// seasons and light by hand. "Close preview" returns to the live display.
if (new URLSearchParams(location.search).has('preview')) setSceneMode('preview');
onSceneMessage((m) => {
  if (m !== 'exitPreview') return;
  setSceneMode('display');
  history.replaceState(null, '', location.pathname);
});

const root = document.getElementById('app-root');
if (!root) throw new Error('index.html has no #app-root; run npm run build:scene');
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
