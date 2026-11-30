import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/matrix/**/*.test.ts'],
    environment: 'node',
    globals: true,
  },
});
