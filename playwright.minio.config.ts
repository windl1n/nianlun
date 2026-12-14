import { defineConfig } from '@playwright/test'
import standard from './playwright.config'

export default defineConfig({
  ...standard,
  testDir: './tests/integration',
  outputDir: 'artifacts/minio-results',
  workers: 1,
  timeout: 90000,
  use: { ...standard.use, trace: 'off', screenshot: 'off' },
})
