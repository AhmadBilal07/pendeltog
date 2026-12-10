import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './ui/App.tsx';
import { connectScene, onSceneMessage, setSceneMode } from './scene/scene.ts';
import './ui/app.css';

connectScene();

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
