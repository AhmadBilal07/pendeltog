import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './ui/App.tsx';
import { DisplayController } from './app/controller.ts';
import { appSettings } from './core/settings.ts';
import { connectScene, onSceneMessage, pushState, setSceneMode } from './scene/scene.ts';
import './ui/app.css';

connectScene();

const params = new URLSearchParams(location.search);

// ?demo runs the real logic on sample departures, clearly labelled "Demo data" (until Settings has the switch).
const display = new DisplayController(
  { render: pushState, reducedMotion: () => matchMedia('(prefers-reduced-motion: reduce)').matches },
  appSettings({ dataMode: params.has('demo') ? 'DEMO' : 'LIVE' }),
);

onSceneMessage((m) => {
  switch (m) {
    case 'onCardTapped': display.toggleBoard(); break;
    case 'onBoardClose': display.closeBoard(); break;
    case 'onBoardInteraction': display.extendBoard(); break;
    case 'exitPreview':
      setSceneMode('display');
      history.replaceState(null, '', location.pathname);
      display.render();
      break;
    default: break;
  }
});

// Polling and rendering run only while the page is visible (screen on, app in front), which saves battery
// and the providers' capacity. Coming back also re-checks the date, in case the device slept past midnight.
const followVisibility = () => {
  if (document.visibilityState === 'visible') {
    display.start();
    display.onClockChanged();
  } else display.stop();
};
document.addEventListener('visibilitychange', followVisibility);
window.addEventListener('online', () => display.onOnline());
followVisibility();

// The original prototype controls (simulated data) open with ?preview, for checking weather,
// seasons and light by hand. "Close preview" returns to the live display.
if (params.has('preview')) setSceneMode('preview');

const root = document.getElementById('app-root');
if (!root) throw new Error('index.html has no #app-root; run npm run build:scene');
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
