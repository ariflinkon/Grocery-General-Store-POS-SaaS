import { defineConfig } from '@playwright/test';

const port = process.env.E2E_PORT ?? '8123';

/** Needs a build (npm run build). Starts its own server with an empty SQLite database and the demo shop: see e2e/serve.sh. */
export default defineConfig({
    testDir: 'e2e',
    outputDir: `/tmp/pos-e2e-results/${port}`,
    workers: 1,           // the tests share one shop
    timeout: 90_000,
    use: { baseURL: `http://127.0.0.1:${port}/`, viewport: { width: 1366, height: 768 }, actionTimeout: process.env.CI ? 25_000 : 8000, launchOptions: process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {} },
    webServer: { command: 'bash e2e/serve.sh', url: `http://127.0.0.1:${port}/up`, timeout: 60_000, reuseExistingServer: false, stderr: 'ignore' },
});
