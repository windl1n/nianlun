// Run on the UI-only package. Restore system controls even on an assertion failure.
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
process.env.NIANLUN_TEST_AVD = '1'
const { appId, shell, cold, act, shot, webView } = await import('./device.mjs')
assert.equal(appId, 'app.nianlun.trial.uitest')
const night = shell('cmd', 'uimode', 'night').match(/Night mode: (no|yes|auto)$/)?.[1]
const mode = shell('wm', 'user-rotation')
const rotation = shell('settings', 'get', 'system', 'user_rotation')
const font = shell('settings', 'get', 'system', 'font_scale')
assert(night && /^(free|lock [0-3])$/.test(mode) && /^[0-3]$/.test(rotation) && /^[0-9.]+$/.test(font))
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
      shot('display-' + label)
      assert(layout.dark)
      assert.deepEqual(layout.overflow, [])
    }
    await check('dark-home')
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
