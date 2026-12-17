// Exercise the actual minified code. Sign only a separate, private test copy
// with this workspace's SDK debug identity. Do not upload this file.
import { strict as assert } from 'node:assert'
import { execFileSync } from 'node:child_process'
import { readFileSync, mkdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { inspectApk, signer } from '../../scripts/android/apk-check.mjs'
import { appId, adb, cold, shot, waitNode, tree, tapNode, back } from './device.mjs'
assert.equal(appId, 'app.nianlun.trial')
const { version, androidApplicationId } = JSON.parse(readFileSync('package.json', 'utf8'))
assert.equal(androidApplicationId, 'io.github.windl1n.nianlun')
const original = 'artifacts/android/nianlun-' + version + '-release-unsigned.apk'
const checksum = () => createHash('sha256').update(readFileSync(original)).digest('hex')
const originalHash = checksum()
assert.equal(readFileSync(original + '.sha256', 'utf8').split(' ')[0], originalHash)
inspectApk(original, androidApplicationId, true)
mkdirSync('.tools/r8qa', { recursive: true })
const check = '.tools/r8qa/debug-only-local.apk'
// Android SDK uses a well-known default debug password. Never read release credentials.
execFileSync(
  'java',
  [
    '-jar',
    signer,
    'sign',
    '--ks',
    '.tools/.android/debug.keystore',
    '--ks-key-alias',
    'androiddebugkey',
    '--ks-pass',
    'stdin',
    '--key-pass',
    'stdin',
    '--v4-signing-enabled',
    'false',
    '--out',
    check,
    original,
  ],
  { input: 'android\nandroid\n', windowsHide: true },
)
execFileSync('java', ['-jar', signer, 'verify', check], { windowsHide: true })
assert.equal(checksum(), originalHash)
assert.match(adb('install', '-r', check), /Success/)
cold(androidApplicationId)
const demo = await waitNode(/先看看示例手记/)
assert.ok(demo.includes('package="' + androidApplicationId + '"'))
tapNode(demo)
await waitNode(/返回我的手记/)
shot('r8-home')
tapNode(await waitNode(/(?:content-desc|text)="年轮"/))
await waitNode(/十二月轮/)
shot('r8-chart')
back()
tapNode(await waitNode(/返回我的手记/))
await waitNode(/先看看示例手记/)
tapNode(await waitNode(/(?:content-desc|text)="设置"/))
await waitNode(/云端同步/)
shot('r8-settings')
cold()
await waitNode(/练琴/)
assert.match(tree(), /text="40"/)
console.log('R8 app opens independently. Trial journal still shows 40 minutes.')
