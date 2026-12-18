import { defineConfig } from 'vitest/config';

/** The real public services, asked a few questions about known companies: by hand only, never in `pnpm verifier` nor the CI. */
export default defineConfig({
  test: { name: 'enrichment-integration', environment: 'node', include: ['test/**/*.integration.test.ts'], testTimeout: 30_000 },
});
