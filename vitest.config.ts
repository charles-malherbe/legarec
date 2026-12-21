import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      {
        plugins: [react()],
        test: {
          name: 'front',
          environment: 'jsdom',
          setupFiles: ['./vitest.setup.ts'],
          include: ['{apps,packages}/*/src/**/*.test.{ts,tsx}'],
          exclude: ['apps/api/src/{platform,modules,health,ai}/**', 'apps/enrichment/**', '**/node_modules/**'],
          css: { modules: { classNameStrategy: 'non-scoped' } },
          testTimeout: 20_000,
        },
      },
      {
        // Real PostgreSQL and Valkey: started by the global setup, or provided by GitHub Actions.
        test: {
          name: 'api',
          environment: 'node',
          root: 'apps/api',
          globalSetup: ['./test/globalSetup.ts'],
          setupFiles: ['./test/setup.ts'],
          include: ['src/{platform,modules,health,ai}/**/*.test.ts', 'test/**/*.test.ts'],
          testTimeout: 20_000,
          hookTimeout: 60_000,
        },
      },
      {
        // The enrichment service: no database server, no network (test/setup.ts blocks it), its own SQLite in memory.
        test: {
          name: 'enrichment',
          environment: 'node',
          root: 'apps/enrichment',
          setupFiles: ['./test/setup.ts'],
          include: ['src/**/*.test.ts', 'test/**/*.test.ts'],
          exclude: ['**/*.integration.test.ts', '**/node_modules/**'],
          testTimeout: 20_000,
        },
      },
      {
        // The MCP server of Claude: a fake fetch stands for the API, nothing leaves the process.
        test: {
          name: 'mcp',
          environment: 'node',
          root: 'apps/mcp',
          include: ['test/**/*.test.ts'],
          testTimeout: 20_000,
        },
      },
      {
        // The registers of the kit (DECISIONS.md, QUESTIONS.md), read as text from the root: no browser, no database.
        test: {
          name: 'docs',
          environment: 'node',
          include: ['scripts/**/*.test.ts'],
        },
      },
    ],
  },
});
