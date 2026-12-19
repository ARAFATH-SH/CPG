import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    exclude: process.env.ILOVEPDF_LIVE === '1' ? [] : ['tests/live/**'],
    environment: 'node',
    testTimeout: 60_000,
  },
});
