import { defineConfig } from '@playwright/test'
import { existsSync } from 'node:fs'
const chrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const executablePath = process.env.CHROME_BIN || (existsSync(chrome) ? chrome : undefined)
export default defineConfig({
  testDir: './tests/e2e',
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
  globalSetup: './tests/e2e/setup.ts',
})
