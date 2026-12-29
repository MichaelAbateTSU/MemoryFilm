import { existsSync } from 'node:fs';
import { defineConfig, devices } from '@playwright/test';

const chrome = '/usr/bin/google-chrome';
const launchOptions = { args: ['--autoplay-policy=no-user-gesture-required'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) };
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 15 * 60_000,
  expect: { timeout: 20_000 },
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: process.env.E2E_URL ?? 'http://localhost:3000',
    trace: 'retain-on-failure',
    actionTimeout: 30_000,
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], launchOptions } },
    { name: 'phone', use: { ...devices['Pixel 7'], launchOptions }, grep: /@phone/ },
    // Browser engines on Linux. They are not the same as Safari or Firefox on a real device.
    { name: 'firefox', use: { ...devices['Desktop Firefox'] }, grep: /@engines/ },
    { name: 'webkit', use: { ...devices['iPhone 15'] }, grep: /@engines/ },
  ],
  webServer: process.env.E2E_URL ? undefined : { command: 'pnpm dev', url: 'http://localhost:3000/api/health', reuseExistingServer: true, timeout: 120_000 },
});
