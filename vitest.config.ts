import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts', 'tools/**/*.test.mjs'],
    environment: 'node',
    // the tests that predate the game modes pin store-by-store rules, which are Hard's
    setupFiles: ['src/testing/storeRules.ts'],
  },
});
