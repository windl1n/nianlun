import { defineConfig } from '@playwright/test'

if (process.env.NIANLUN_TEST_AVD !== '1')
  throw Error('Use npm run test:avd:ui with the dedicated emulator')
export default defineConfig({
  testDir: '../e2e',
  workers: 1,
  timeout: 90000,
  expect: { timeout: 8500 },
  outputDir:
    process.env.NIANLUN_AVD_API === '37'
      ? '../../artifacts/avd/api37/results'
      : '../../artifacts/avd/results',
  reporter: 'list',
  // Only include tests that exercise the app via platform-independent UI.
  grep: /(?:activities|daily|filters|preferences|rings|scale)\.spec\.ts|跨月新增|跨周默认|备份校验值|损坏文件不替换|默认分类改名|手指翻阅|滚轮触摸/,
  use: { trace: 'retain-on-failure' },
})
