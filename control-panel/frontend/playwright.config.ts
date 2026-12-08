import { defineConfig } from '@playwright/test'

// Control Panel screen tests (npm run test:e2e), in Chrome the way a person would click.
// They run ONLY against a local demo copy started here with the cloud turned off (empty VITE_ addresses),
// so they never touch the live database, bills or logins. Each test starts with an empty browser.
const PORT = 5182

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  expect: { timeout: 8_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${PORT}`,
    channel: 'chrome', // the Chrome already installed on this computer: no browser download
    headless: true,
    viewport: { width: 1360, height: 900 },
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  outputDir: './e2e-results',
  webServer: {
    command: `npx vite --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}/`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: { VITE_API_URL: '', VITE_SUPABASE_URL: '', VITE_SUPABASE_PUBLISHABLE_KEY: '', VITE_CONTROL_API_URL: '', VITE_APP_URL: '' },
  },
})
