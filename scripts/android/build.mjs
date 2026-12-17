import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { basename } from 'node:path'
import assert from 'node:assert/strict'
import { inspectApk } from './apk-check.mjs'

const windows = process.platform === 'win32'
const candidate = process.argv.includes('--candidate')
const uiTest = process.argv.includes('--ui-test')
assert.ok(!(candidate && uiTest))
const tasks = [
  candidate ? ':app:assembleRelease' : ':app:assembleDebug',
  ':app:testDebugUnitTest',
  '--console',
  'plain',
]
if (candidate) tasks.push(':app:lintDebug', ':app:lintRelease')
if (uiTest) tasks.push('-PnianlunUiTest=true')
const result = spawnSync(
  windows ? 'cmd.exe' : './gradlew',
  windows ? ['/d', '/s', '/c', 'gradlew.bat', ...tasks] : tasks,
  {
    cwd: 'android',
    stdio: 'inherit',
    windowsHide: true,
  },
)
if (result.status !== 0) process.exit(result.status ?? 1)
const { version, androidVersionCode } = JSON.parse(readFileSync('package.json', 'utf8'))
assert.match(version, /^\d+\.\d+\.\d+$/)
const type = candidate ? 'release' : 'debug'
const suffix = candidate ? 'release-unsigned' : 'debug'
const from = 'android/app/build/outputs/apk/' + type + '/'
const meta = JSON.parse(readFileSync(from + 'output-metadata.json', 'utf8'))
const trialId = uiTest ? 'app.nianlun.trial.uitest' : 'app.nianlun.trial'
assert.equal(meta.applicationId, candidate ? 'io.github.windl1n.nianlun' : trialId)
assert.equal(meta.elements.length, 1)
const apk = meta.elements[0]
assert.equal(apk.versionName, version)
assert.equal(apk.versionCode, androidVersionCode)
assert.equal(apk.outputFile, 'app-' + suffix + '.apk')
const certificate = inspectApk(from + apk.outputFile, meta.applicationId, candidate)
const dir = uiTest ? 'artifacts/avd' : 'artifacts/android'
mkdirSync(dir, { recursive: true })
if (certificate && !uiTest) {
  // A regenerated debug keystore cannot update an already installed trial APK.
  const pin = dir + '/nianlun-debug-cert.sha1'
  if (existsSync(pin)) {
    assert.equal(
      certificate,
      readFileSync(pin, 'utf8').trim().toUpperCase(),
      '试用签名已变化。请恢复原调试密钥库后再打包，以便覆盖安装并保留手记。',
    )
  } else writeFileSync(pin, certificate + '\n', { flag: 'wx' })
}
const dest = uiTest ? dir + '/ui-test.apk' : dir + '/nianlun-' + version + '-' + suffix + '.apk'
copyFileSync(from + apk.outputFile, dest)
const sha = createHash('sha256').update(readFileSync(dest)).digest('hex')
writeFileSync(dest + '.sha256', sha + '  ' + basename(dest) + '\n')
console.log(dest, sha)
