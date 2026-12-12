import { parseDemoScenario, parseDemoWeather } from './core/demo.ts';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Analytics } from '@vercel/analytics/react';
import { SpeedInsights } from '@vercel/speed-insights/react';
import { App } from './ui/App.tsx';
import { DisplayController, safeLocalStorage } from './app/controller.ts';
import { Preferences } from './app/persist.ts';
import { ScreenWake } from './app/wakelock.ts';
import { config } from './config.ts';
import { DEFAULT_ROUTE } from './core/route.ts';
import { StationSearch } from './data/stations.ts';
import { connectScene, onSceneMessage, pushState, setSceneMode } from './scene/scene.ts';
import './ui/app.css';

connectScene();

const params = new URLSearchParams(location.search);
const storage = safeLocalStorage();
const prefs = new Preferences(storage);
const savedRoute = prefs.loadRoute();
// ?demo runs the real logic on sample departures, clearly labelled "Demo data", for this visit only.
const demoVisit = params.has('demo');
const saved = prefs.loadSettings();

const display = new DisplayController(
  {
    render: pushState, storage, reducedMotion: () => matchMedia('(prefers-reduced-motion: reduce)').matches,
    demoScenario: parseDemoScenario(params.get('demo')) ?? undefined,
    demoWeather: parseDemoWeather(params.get('weather')) ?? undefined,
    // &offline pretends there is no network, to see the offline screen.
    online: () => navigator.onLine && !params.has('offline'),
  },
  // Demo data only through a ?demo link; a demo mode saved by older versions is ignored.
  { ...saved, dataMode: demoVisit ? 'DEMO' : 'LIVE' },
  savedRoute ?? DEFAULT_ROUTE,
);
const wake = new ScreenWake();
wake.setEnabled(saved.keepScreenOn);
const search = new StationSearch((input, init) => fetch(input, init), config.geocoderUrl, config.enturClientName);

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
window.addEventListener('offline', () => display.render());
followVisibility();

// The original prototype controls (simulated data) open with ?preview, for checking weather,
// seasons and light by hand. "Close preview" returns to the live display.
if (params.has('preview')) setSceneMode('preview');

const root = document.getElementById('app-root');
if (!root) throw new Error('index.html has no #app-root; run npm run build:scene');
createRoot(root).render(
  <StrictMode>
    <App display={display} prefs={prefs} search={search} wake={wake} firstRun={savedRoute === null && !params.has('preview')} demoVisit={demoVisit} />
    {/* Vercel Web Analytics (page views, no cookies) and Speed Insights (real users' load and responsiveness
        timings). Both send only once deployed on Vercel, with each enabled for the project. */}
    <Analytics />
    <SpeedInsights />
  </StrictMode>,
);
