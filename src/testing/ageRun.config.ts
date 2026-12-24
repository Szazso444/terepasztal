// `npx vitest run --config src/testing/ageRun.config.ts`: the age run (ageRun.measure.ts), which
// `npm test` leaves out.
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/testing/ageRun.measure.ts'],
    environment: 'node',
    testTimeout: 0,
    disableConsoleIntercept: true,
  },
});
