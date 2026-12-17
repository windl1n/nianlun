import { defineConfig } from '@playwright/test'
import standard from '../../playwright.config'

// Deliberately use Playwright's patched engines. Neither represents the
// standalone Safari app, a mobile OS, or Chromium's installation prompt.
export default defineConfig({
  ...standard,
  workers: 2,
  timeout: 55000,
  outputDir: '../../artifacts/engine-results',
  use: { ...standard.use, launchOptions: {} },
  projects: [
    { name: 'firefox', use: { browserName: 'firefox' } },
    {
      name: 'webkit',
      // Parallel WebKit processes intermittently lost the test channel on NixOS.
      workers: process.platform === 'linux' ? 1 : 2,
      use: { browserName: 'webkit' },
    },
  ],
  // Touch gestures and safe-area overrides use Chromium's debugging protocol.
  grepInvert: /滚轮触摸|移动触摸/,
})
