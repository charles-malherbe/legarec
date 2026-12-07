import { defineConfig } from '@playwright/test';

// GitHub Actions (.github/workflows/e2e.yml): fewer browsers on its smaller machine, one more try for a slow first page,
// each failure kept with what the page showed; on a computer of the team, the servers already running are reused.
const ci = Boolean(process.env.CI);

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: ci,
  retries: ci ? 1 : 0,
  workers: ci ? 2 : 4,
  reporter: ci ? [['line'], ['github']] : 'line',
  use: { baseURL: 'http://localhost:5173', locale: 'fr-FR', timezoneId: 'Europe/Paris', trace: ci ? 'retain-on-failure' : 'off' },
  webServer: [
    { command: 'pnpm --filter @legarec/espace dev', url: 'http://localhost:5173', reuseExistingServer: !ci, timeout: 120_000 },
    { command: 'pnpm --filter @legarec/partenaires dev', url: 'http://localhost:5174', reuseExistingServer: !ci, timeout: 120_000 },
    { command: 'pnpm --filter @legarec/paiement dev', url: 'http://localhost:5175', reuseExistingServer: !ci, timeout: 120_000 },
  ],
});
