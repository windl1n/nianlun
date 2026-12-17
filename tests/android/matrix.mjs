import { execFileSync, spawnSync } from 'node:child_process'
import { join } from 'node:path'
import assert from 'node:assert/strict'

// Keep the real transfer fixture intact. Refuse to install any other package.
process.env.NIANLUN_TEST_AVD = '1'
const { appId, adb } = await import('./device.mjs')
assert.equal(appId, 'app.nianlun.trial.uitest')
const apk = 'artifacts/avd/ui-test.apk'
const aapt = join(
  process.env.ANDROID_HOME,
  'build-tools',
  '37.0.0',
  process.platform === 'win32' ? 'aapt2.exe' : 'aapt2',
)
const metadata = execFileSync(aapt, ['dump', 'badging', apk], { encoding: 'utf8', windowsHide: true })
assert.equal(metadata.match(/^package: name='([^']+)'/m)?.[1], appId)
assert.match(adb('install', '-r', apk), /Success/)

const result = spawnSync(
  process.execPath,
  [
    'node_modules/@playwright/test/cli.js',
    'test',
    '--config=tests/android/playwright.config.ts',
    ...process.argv.slice(2),
  ],
  { stdio: 'inherit', windowsHide: true },
)
process.exitCode = result.status ?? 1
