import { defineConfig } from 'vitest/config';

// `#lib/*` resolves through the `imports` field in package.json, so no alias is needed.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
