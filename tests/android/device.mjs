// This harness only targets the project's disposable, named emulator.
import { _android } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'

export const appId = 'app.nianlun.trial' + (process.env.NIANLUN_TEST_AVD === '1' ? '.uitest' : '')
const api = process.env.NIANLUN_AVD_API || '35'
assert.ok(api === '35' || api === '37', 'Unknown QA system image')
const expectedName = api === '35' ? 'nianlun_qa' : 'nianlun_qa37'
export const out = api === '35' ? 'artifacts/avd/' : 'artifacts/avd/api37/'
mkdirSync(out, { recursive: true })
const port = 5077
const serial = 'emulator-5580'
export const adb = (...args) =>
  execFileSync('adb', ['-P', String(port), '-s', serial, ...args], {
    windowsHide: true,
    timeout: 30000,
    encoding: 'utf8',
  })
assert.equal(
  adb('emu', 'avd', 'name').split(/\r?\n/)[0].trim(),
  expectedName,
  'Use the matching dedicated emulator only',
)
assert.equal(adb('shell', 'getprop', 'ro.kernel.qemu').trim(), '1')
assert.equal(adb('shell', 'getprop', 'ro.build.version.sdk').trim(), api)
export const shell = (...args) => adb('shell', ...args).trim()
export const shot = (name) =>
  writeFileSync(
    out + name + '.png',
    execFileSync('adb', ['-P', String(port), '-s', serial, 'exec-out', 'screencap', '-p'], {
      windowsHide: true,
      timeout: 15000,
      maxBuffer: 8000000,
    }),
  )
export async function webView(callback) {
  const devices = await _android.devices({ port, omitDriverInstall: true })
  try {
    const d = devices.find((v) => v.serial() === serial)
    d.setDefaultTimeout(12000)
    const w = await d.webView({ pkg: appId })
    const p = await w.page()
    p.setDefaultTimeout(8000)
    const errors = []
    p.on('pageerror', (err) => errors.push(err.message))
    // A cold emulator starts the WebView and opens SQLite before the first
    // frame. Use the same budget as the independent screenshot check.
    await p.locator('.nl-app').waitFor({ timeout: 15000 })
    assert.equal(new URL(p.url()).origin, 'https://localhost')
    assert.equal(await p.evaluate(() => window.Capacitor?.getPlatform()), 'android')
    await callback(p)
    assert.deepEqual(errors, [])
  } catch (e) {
    shot('failure')
    throw e
  } finally {
    for (const d of devices) await d.close()
  }
}
export function cold(id = appId) {
  shell('am', 'force-stop', id)
  const result = shell('am', 'start', '-W', '-n', id + '/app.nianlun.trial.MainActivity')
  assert.match(result, /Status: ok/)
  assert.match(result, /LaunchState: COLD/)
}
export const act = (p, k) => p.locator('[data-act="' + k + '"]:visible').first()
// Resolve the actual theme, including light-dark() and color-mix(), to screenshot RGB.
export const pixelMatches = async (locator, property = 'backgroundColor') => {
  const [r, g, b] = await locator.evaluate((element, property) => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 1
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = getComputedStyle(element)[property]
    ctx.fillRect(0, 0, 1, 1)
    return Array.from(ctx.getImageData(0, 0, 1, 1).data)
  }, property)
  return (data, offset, tolerance = 6) =>
    Math.abs(data[offset] - r) < tolerance &&
    Math.abs(data[offset + 1] - g) < tolerance &&
    Math.abs(data[offset + 2] - b) < tolerance
}
export const back = () => shell('input', 'keyevent', '4')
export const tree = () => {
  const file = '/sdcard/nianlun-qa-ui.xml'
  // AOSP 35 sometimes returns exit code zero but no UI root, or exits with
  // 137 on binder teardown after writing the tree. Require an explicit fresh
  // dump before reading the file. Never retry taps or other user actions.
  let success = false
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      if (shell('uiautomator', 'dump', file).includes('dumped to: ' + file)) {
        success = true
        break
      }
    } catch (error) {
      if (error.status !== 137 || !error.stdout?.includes('dumped to:')) throw error
    }
    console.warn('No confirmed UI snapshot, attempt', attempt)
  }
  assert.ok(success, 'Android could not take a fresh UI snapshot')
  const xml = shell('cat', file)
  assert.ok(xml.endsWith('</hierarchy>'))
  return xml
}
export function tapNode(node) {
  const m = node.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/)
  if (!m) throw new Error('Missing Android selection bounds')
  const [x, y, r, b] = m.slice(1).map(Number)
  shell('input', 'tap', String(Math.trunc((x + r) / 2)), String(Math.trunc((y + b) / 2)))
}
export async function waitNode(filter) {
  for (let i = 0; i < 4; i++) {
    await delay(500)
    const xml = tree()
    const node = xml.match(/<node\b[^>]*>/g)?.find((n) => filter.test(n))
    if (node) return node
  }
  shot('system-dialog')
  throw new Error('Did not find expected Android control ' + filter)
}

export async function pickJSON(p, path, action) {
  const filename = 'QA-' + Date.now() + '.json'
  const target = '/sdcard/Download/' + filename
  adb('push', path, target)
  shell(
    'am',
    'broadcast',
    '-a',
    'android.intent.action.MEDIA_SCANNER_SCAN_FILE',
    '-d',
    'file://' + target,
  )
  await delay(1400)
  await act(p, 'page:settings').click()
  await act(p, action).click()
  const node = await waitNode(new RegExp('text="' + filename.replace('.json', '(\\.json)?') + '"'))
  shot(action === 'upload' ? 'pick-document' : 'pick-credentials')
  tapNode(node)
}
