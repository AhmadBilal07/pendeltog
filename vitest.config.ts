import { defineConfig } from 'vitest/config';

// Kept separate from vite.config.ts so tests don't run the PWA plugin.
export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts', 'src/**/*.test.ts'],
    environment: 'node',
  },
});
