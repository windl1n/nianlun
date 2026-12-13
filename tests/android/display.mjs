// Run on the UI-only package. Restore system controls even on an assertion failure.
import assert from 'node:assert/strict'
import { expect } from '@playwright/test'
import sharp from 'sharp'
import { setTimeout as delay } from 'node:timers/promises'
process.env.NIANLUN_TEST_AVD = '1'
const { appId, shell, cold, act, out, shot, webView } = await import('./device.mjs')
assert.equal(appId, 'app.nianlun.trial.uitest')
const night = shell('cmd', 'uimode', 'night').match(/Night mode: (no|yes|auto)$/)?.[1]
const mode = shell('wm', 'user-rotation')
const rotation = shell('settings', 'get', 'system', 'user_rotation')
const font = shell('settings', 'get', 'system', 'font_scale')
assert(night && /^(free|lock [0-3])$/.test(mode) && /^[0-3]$/.test(rotation) && /^[0-9.]+$/.test(font))
// Android may resize the WebView before its rotated buffer is on screen.
// In this fixture the dark save button fills about 4–6% of the screenshot
// on the right. The old portrait frame cropped in landscape has no such fill.
async function renderedLandscape() {
  shot('display-landscape-editor')
  const { data, info } = await sharp(out + 'display-landscape-editor.png')
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  if (info.width <= info.height) return 0
  let count = 0
  for (let i = 0; i < data.length; i += 4) {
    if ((i / 4) % info.width < info.width / 2) continue
    if (
      Math.abs(data[i] - 164) < 10 &&
      Math.abs(data[i + 1] - 226) < 10 &&
      Math.abs(data[i + 2] - 189) < 10
    )
      count++
  }
  return count / (info.width * info.height)
}
async function verifyHitTargets(p) {
  const hit = await p.evaluate(() => {
    const nodes = [...document.querySelectorAll('.nl-cell, [data-act="quick"], nav button, .nl-cog')]
    const visible = nodes.filter((el) => el.getClientRects().length)
    return {
      actions: visible.filter((el) => el.matches('[data-act="quick"]')).length,
      cells: visible.filter((el) => el.matches('.nl-cell')).length,
      blocked: visible
        .filter((el) => {
          const b = el.getBoundingClientRect()
          return !el.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2))
        })
        .map((el) => el.getAttribute('data-act')),
    }
  })
  assert.deepEqual(hit, { actions: 1, cells: 7, blocked: [] })
}
const getLayout = async (p) =>
  p.evaluate(() => ({
    width: innerWidth,
    height: innerHeight,
    dark: matchMedia('(prefers-color-scheme: dark)').matches,
    overflow: [
      ...document.querySelectorAll(
        '.nl-app,.nl-main,.nl-bar,.nl-grid,dialog[open],.nl-ring-box,.nl-setting,.nl-block',
      ),
    ]
      .filter((e) => e.clientWidth && e.scrollWidth > e.clientWidth + 2)
      .map((e) => [e.className, e.clientWidth, e.scrollWidth]),
  }))
try {
  // Finish the test activity before changing System UI. Otherwise AOSP can
  // recreate it concurrently with am start -W and lose the launch waiter.
  shell('am', 'force-stop', appId)
  shell('cmd', 'uimode', 'night', 'yes')
  shell('wm', 'user-rotation', 'lock', '0')
  shell('settings', 'put', 'system', 'font_scale', '1.3')
  await delay(1000)
  cold()
  await delay(3800)
  shot('display-before-devtools')
  await webView(async (p) => {
    await p.emulateMedia({ colorScheme: null })
    await p.locator('.nl-week').waitFor()
    const check = async (label) => {
      await delay(400)
      const layout = await getLayout(p)
      console.log(label, JSON.stringify(layout))
      if (label === 'landscape-editor')
        await expect.poll(renderedLandscape, { timeout: 12000 }).toBeGreaterThan(0.02)
      else shot('display-' + label)
      assert(layout.dark)
      assert.deepEqual(layout.overflow, [])
    }
    await check('dark-home')
    await verifyHitTargets(p)
    await act(p, 'page:activities').click()
    await check('dark-activities')
    await act(p, 'page:ring').click()
    await act(p, 'mode:years').click()
    await check('dark-years')
    await act(p, 'page:settings').click()
    await check('dark-settings')
    await act(p, 'page:home').click()
    await p.locator('.nl-cell.chosen').first().click()
    await p.locator('dialog [name=note]').fill('旋转后保留未提交草稿')
    await check('dark-editor')
    shell('wm', 'user-rotation', 'lock', '1')
    await p.waitForFunction(() => innerWidth > innerHeight, undefined, { timeout: 10000 })
    await check('landscape-editor')
    const save = await p.locator('#nl-save-entry').boundingBox()
    assert(save && save.y >= 0 && save.y + save.height <= (await getLayout(p)).height)
    assert.equal(await p.locator('dialog [name=note]').inputValue(), '旋转后保留未提交草稿')
    await act(p, 'close').click()
    await check('landscape-home')
    await verifyHitTargets(p)
    await act(p, 'quick').click()
    await p.locator('dialog[open]').waitFor()
    await act(p, 'close').click()
    await act(p, 'page:ring').click()
    await check('landscape-ring')
  })
} finally {
  shell('cmd', 'uimode', 'night', night)
  shell('settings', 'put', 'system', 'font_scale', font)
  shell('wm', 'user-rotation', 'lock', rotation)
  if (mode === 'free') shell('wm', 'user-rotation', 'free')
  assert.equal(shell('wm', 'user-rotation'), mode)
  assert.equal(shell('settings', 'get', 'system', 'font_scale'), font)
  assert.equal(shell('cmd', 'uimode', 'night'), 'Night mode: ' + night)
}
