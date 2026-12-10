import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error: plain JavaScript build tool without type declarations
import { ROOT, buildFromSources } from '../tools/build-scene.mjs';

describe('scene page', () => {
  const built: string = buildFromSources();

  it('index.html matches the prototype and bridge sources (run npm run build:scene)', () => {
    expect(readFileSync(join(ROOT, 'index.html'), 'utf8')).toBe(built);
  });

  it('loads the scene scripts before the app module', () => {
    const bridge = built.indexOf('window.TrainClock = {');
    const app = built.indexOf('<script type="module" src="/src/main.tsx">');
    expect(bridge).toBeGreaterThan(0);
    expect(app).toBeGreaterThan(bridge);
  });

  it('is titled Pendeltog and has the install icons', () => {
    expect(built).toContain('<title>Pendeltog</title>');
    expect(built).toContain('rel="apple-touch-icon"');
    expect(built).not.toContain('Drammen • Train clock');
  });

  it('drops the prototype brief and keeps the preview controls hidden', () => {
    expect(built).not.toContain('**Design baseline:**');
    expect(built).toContain('<div class="devpanel" id="devPanel" hidden>');
  });
});
