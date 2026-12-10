import { useEffect, useState } from 'react';
import { onSceneMessage } from '../scene/scene.ts';

/**
 * The app's own UI, drawn above the scene. For now it only answers the long-press with the
 * settings panel shell; departures, stations and settings arrive in the next steps.
 */
export function App() {
  const [settingsOpen, setSettingsOpen] = useState(false);

  useEffect(() => onSceneMessage((m) => {
    if (m === 'openSettings') setSettingsOpen(true);
  }), []);

  useEffect(() => {
    if (!settingsOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setSettingsOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [settingsOpen]);

  if (!settingsOpen) return null;
  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-labelledby="settings-title">
      <div className="panel">
        <header className="panel-head">
          <h1 id="settings-title">Pendeltog · Settings</h1>
          <button type="button" onClick={() => setSettingsOpen(false)} autoFocus>Back to clock</button>
        </header>
        <p className="muted">Route, walking times and display settings arrive in the next step.</p>
      </div>
    </div>
  );
}
