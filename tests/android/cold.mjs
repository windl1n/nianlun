// Force-stop tests are distinct from WebView reloads. Keep the first half
// free of CDP connections so the WebView can start without a debugger.
import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'
import { expect } from '@playwright/test'
import sharp from 'sharp'
import { appId, shell, cold, act, out, shot, webView } from './device.mjs'
assert.equal(appId, 'app.nianlun.trial')
// Pixel comparison avoids AOSP UiAutomation's intermittent null root. Read
// the static week table on each known emulator. Ignore the system clock,
// animated landscape and navigation bar. A cold UI can be ahead of the
// compositor, so never accept the blank startup screen as a reference.
async function week(name) {
  shot(name)
  const screen = sharp(out + name + '.png')
  const { width, height } = await screen.metadata()
  const density = width === 720 && height === 1280 ? 2 : width === 1080 && height === 2220 ? 2.75 : 0
  assert.ok(density, 'Unknown screenshot dimensions')
  const margin = 16 * density
  return screen
    .extract({
      left: margin,
      // The 568px-tall viewport has a more compact header. Keep the
      // whole sample within the week, above the animated forest.
      top: Math.round((width === 720 ? 88 : 112) * density),
      width: width - 2 * margin,
      height: Math.round(190 * density),
    })
    .ensureAlpha()
    .raw()
    .toBuffer()
}
function showsWeek(pixels) {
  let badge = 0,
    ink = 0,
    selected = 0
  for (let i = 0; i < pixels.length; i += 4) {
    const r = pixels[i],
      g = pixels[i + 1],
      b = pixels[i + 2]
    if (r < 50 && g > 65 && g < 110 && b > 50 && b < 95) badge++
    if (r < 60 && g < 70 && b < 70) ink++
    if (r >= 212 && r <= 222 && g >= 230 && g <= 240 && b >= 224 && b <= 234) selected++
  }
  // Today's filled circle, the day/activity text, and the filled 40-minute cell.
  return badge > 650 && ink > 600 && selected > 1000
}
cold()
await webView(async (page) => {
  await expect(page.locator('.nl-table-row.foot .nl-sum')).toHaveText('40')
  await expect(page.locator('.nl-stream')).toContainText('音阶 2')
  await expect(page.locator('.nl-cell.chosen')).toHaveText('40')
})
let reference
await expect
  .poll(
    async () => {
      reference = await week('cold-reference')
      return showsWeek(reference)
    },
    { timeout: 15000 },
  )
  .toBe(true)
console.log('Verified rendered reference with badge, text and 40-minute cell')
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
