import { defineConfig } from '@playwright/test'
import { resolve } from 'node:path'
import { executablePath } from './tests/support/chromium.mjs'
export default defineConfig({
  testDir: resolve('tests/e2e'),
  timeout: 40000,
  expect: { timeout: 5000 },
  fullyParallel: true,
  workers: 3,
  reporter: 'list',
  use: {
    launchOptions: { executablePath },
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
    viewport: { width: 1280, height: 850 },
    colorScheme: 'light',
    reducedMotion: 'reduce',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    actionTimeout: 6000,
  },
  globalSetup: resolve('tests/e2e/setup.ts'),
})
