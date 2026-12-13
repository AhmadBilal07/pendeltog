import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
// @ts-expect-error plain JS build tool, no types
import { ROOT, buildFromSources } from './tools/build-scene.mjs';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

/**
 * Dev only: the scene's sources (prototype, bridge.css, bridge.js) are compiled into index.html.
 * When one changes, rebuild index.html and reload the page. React code hot-swaps without this.
 */
function sceneReload(): Plugin {
  const sources = ['design/prototype-v5.6.html', 'src/scene/bridge.css', 'src/scene/bridge.js', 'src/scene/loader.html'].map((f) => join(ROOT, f));
  const out = join(ROOT, 'index.html');
  return {
    name: 'pendeltog-scene-reload',
    apply: 'serve',
    configureServer(server) {
      server.watcher.add(sources);
      server.watcher.on('change', (file) => {
        if (!sources.includes(file)) return;
        try {
          const html = buildFromSources();
          if (readFileSync(out, 'utf8') !== html) writeFileSync(out, html);
          server.config.logger.info(`scene rebuilt (${file.slice(ROOT.length + 1)})`, { timestamp: true });
          server.ws.send({ type: 'full-reload' });
        } catch (e) {
          server.config.logger.error(`scene rebuild failed: ${(e as Error).message}`, { timestamp: true });
        }
      });
    },
  };
}

/**
 * Dev only: a service worker installed by a production build (npm run preview) on the same address keeps serving
 * its cached copy, so the dev server's changes never show. Answer its update check with a worker that removes
 * itself and reloads the open pages once; from then on the dev server serves everything.
 */
/**
 * ?at=HH:MM (or YYYY-MM-DDTHH:MM) runs the page at that Oslo time; see tools/test-clock.js. On the dev server
 * always; in the built app only together with ?demo, so demo links can show a day or the seasons sped up while
 * real use never runs on a test clock.
 */
function testClock(): Plugin {
  let dev = false;
  return {
    name: 'pendeltog-test-clock',
    configResolved(c) { dev = c.command === 'serve'; },
    transformIndexHtml() {
      // First in <head>, before the scene's scripts read the time.
      const script = readFileSync(join(ROOT, 'tools', 'test-clock.js'), 'utf8');
      return [{ tag: 'script', children: `window.__pendeltogDevClock=${dev};\n${script}`, injectTo: 'head-prepend' }];
    },
  };
}

function retireServiceWorker(): Plugin {
  const worker = `self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil((async () => {
  for (const key of await caches.keys()) await caches.delete(key);
  await self.registration.unregister();
  for (const client of await self.clients.matchAll({ type: 'window' })) client.navigate(client.url);
})()));
`;
  return {
    name: 'pendeltog-retire-sw',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/sw.js', (_req, res) => {
        res.setHeader('Content-Type', 'text/javascript');
        res.setHeader('Cache-Control', 'no-store');
        res.end(worker);
      });
    },
  };
}

export default defineConfig({
  server: { host: true, port: 4173 },
  // The production preview gets its own address: its offline service worker must never take over the dev server's.
  preview: { host: true, port: 4174 },
  plugins: [
    react(),
    sceneReload(),
    retireServiceWorker(),
    testClock(),
    VitePWA({
      // A new version is picked up automatically the next time the app is opened.
      registerType: 'autoUpdate',
      injectRegister: 'auto',
      includeAssets: ['favicon-64.png', 'icons/apple-touch-icon-180.png'],
      manifest: {
        name: 'Pendeltog',
        short_name: 'Pendeltog',
        description: 'Always-on commuter train clock: the next train you can catch, its track and when to leave.',
        lang: 'en',
        start_url: '/',
        scope: '/',
        display: 'fullscreen',
        display_override: ['fullscreen', 'standalone'],
        orientation: 'any', // landscape and portrait both have a layout
        // Android shows its launch screen (the icon on this colour) until the page draws: the loader's colour, so
        // the loading screen follows on without a jump from black.
        background_color: '#0E2A33',
        theme_color: '#0E2A33',
        icons: [
          // Vector icons first: a browser that supports them draws the train at exactly the size it needs, so it is
          // never an enlarged picture; others skip them and use the big PNGs below.
          { src: '/icons/maskable.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'maskable' },
          { src: '/icons/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          // Only big icons: Android takes the closest size and enlarges it for its launch screen (about 720 px wide on
          // sharp screens), which blurred a 192 px icon; from 512 or 1024 px it only ever shrinks.
          { src: '/icons/icon-1024.png', sizes: '1024x1024', type: 'image/png', purpose: 'any' },
          { src: '/icons/maskable-1024.png', sizes: '1024x1024', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // The scene page embeds its artwork and cloud textures (about 3 MB); allow it into the offline cache.
        maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
        globPatterns: ['**/*.{js,css,html,png,svg,webmanifest,woff2}'],
        // Provider data (Entur, MET) is never cached by the service worker: the app keeps its own
        // timestamped snapshots so stale data is always labelled as such.
        navigateFallback: 'index.html',
      },
    }),
  ],
  build: {
    // The scene page is large by design (inline SVG and textures); don't warn about it.
    chunkSizeWarningLimit: 4096,
  },
});
