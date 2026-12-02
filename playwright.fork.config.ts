import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests/fork',
  workers: 1,
  timeout: 180_000,
  reporter: 'list',
  outputDir: '.tmp/fork-results',
  use: { baseURL: 'http://127.0.0.1:4174', channel: 'chrome', trace: 'retain-on-failure' },
  webServer: [
    { command: 'node tests/fork-server.mjs', url: 'http://127.0.0.1:3000/health', timeout: 180_000, reuseExistingServer: false },
    { command: 'npm run dev -- --port 4174 --strictPort', url: 'http://127.0.0.1:4174', reuseExistingServer: false },
  ],
})
