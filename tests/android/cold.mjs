// Force-stop tests are distinct from WebView reloads. Keep the first half
// free of CDP connections so the WebView can start without a debugger.
import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'
import { expect } from '@playwright/test'
import sharp from 'sharp'
import { appId, shell, cold, act, out, shot, webView } from './device.mjs'
assert.equal(appId, 'app.nianlun.trial')
// Pixel comparison avoids AOSP UiAutomation's intermittent null root. Read
// only the static week table on the specified 720x1280 emulator. The clock,
// status icons, animated landscape and navigation bar are not compared.
async function week(name) {
  shot(name)
  const screen = sharp(out + name + '.png')
  const { width, height } = await screen.metadata()
  assert.equal(width, 720)
  assert.equal(height, 1280)
  return screen.extract({ left: 32, top: 221, width: 656, height: 390 }).raw().toBuffer()
}
cold()
await webView(async (page) => {
  await expect(page.locator('.nl-table-row.foot .nl-sum')).toHaveText('40')
  await expect(page.locator('.nl-stream')).toContainText('音阶 2')
})
const reference = await week('cold-reference')
const results = { screen: [], webview: [] }
let lastPid = shell('pidof', appId)
for (const method of Object.keys(results)) {
  for (let i = 0; i < 10; i++) {
    const start = performance.now()
    cold()
    const pid = shell('pidof', appId)
    assert.match(pid, /^\d+$/)
    assert.notEqual(pid, lastPid)
    lastPid = pid
    if (method === 'screen') {
      await expect
        .poll(async () => (await week('cold-' + i)).equals(reference), {
          timeout: 15000,
          intervals: [450, 600, 850],
        })
        .toBe(true)
    } else {
      await webView(async (page) => {
        await expect(page.locator('.nl-table-row.foot .nl-sum')).toHaveText('40')
        await expect(page.locator('.nl-stream')).toContainText('音阶 2')
        await act(page, 'page:settings').click()
        await expect(page.locator('.nl-drive')).toContainText('未开启')
      })
    }
    const elapsed = Math.round(performance.now() - start)
    results[method].push(elapsed)
    console.log(method, i + 1, 'cold launch + checks ms', elapsed)
  }
}
console.log('20 independent processes verified without clearing SQLite')
