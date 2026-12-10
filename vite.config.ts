import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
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
        orientation: 'landscape',
        background_color: '#000000',
        theme_color: '#0E2A33',
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: '/icons/maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
          { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // The scene page embeds its artwork and cloud textures (about 3 MB); allow it into the offline cache.
        maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
        globPatterns: ['**/*.{js,css,html,png,svg,webmanifest}'],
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
