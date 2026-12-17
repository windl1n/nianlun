// Real WebView, Android Keystore, DocumentsUI and HTTP over adb reverse. No personal account.
import { chromium, expect } from '@playwright/test'
import { once } from 'node:events'
import { executablePath } from '../support/chromium.mjs'
import { listenLocal, staticSite } from '../support/serve.mjs'
import { TestDAV } from '../support/webdav.mjs'
import {
  adb,
  act,
  cold,
  webView,
  shot,
  shell,
  out,
  tree,
  waitNode,
  tapNode,
  pickJSON,
} from './device.mjs'
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'

// Keep the address stable so a repeat run uses the same journal binding.
const port = 'tcp:52827'
const cloud = new TestDAV()
cloud.endpoint = 'http://127.0.0.1:52827/dav/'
const server = staticSite('dist', '/nianlun/', true)
const urlBase = await listenLocal(server)
const browser = await chromium.launch({ executablePath })
const web = await browser.newPage({ timezoneId: 'UTC', locale: 'zh-CN' })
const home = async (p) => act(p, 'page:home').click()
const settings = async (p) => act(p, 'page:settings').click()
const total = (p, t) => expect(p.locator('.nl-table-row.foot .nl-sum')).toHaveText(String(t))
const stage = (p, s) => expect(p.locator('#nl-sync')).toHaveAttribute('data-stage', s, { timeout: 9000 })
const passphrase = 'fictional backup 060 for DAV'
async function prepare(android) {
  await settings(android)
  if (await act(android, 'sync:disconnect').isVisible()) {
    await act(android, 'sync:disconnect').click()
    await android.locator('dialog.ask [type=submit]').click()
  }
  await act(android, 'sync:webdav').click()
  await act(android, 'sync:manual').click()
  if (await act(android, 'sync:restore').isVisible()) await act(android, 'sync:restore').click()
  else {
    await android.locator('#webdav-endpoint').fill(cloud.endpoint)
    await android.locator('#webdav-folder').fill(cloud.folder)
    await android.locator('#webdav-username').fill(cloud.username)
    await android.locator('#webdav-password').fill(cloud.password)
    await act(android, 'webdav:connect').click()
  }
  await stage(android, 'confirm')
  await act(android, 'sync:confirm').click()
  await stage(android, 'done')
  await act(android, 'credentials:export').click()
  await android.locator('#credentials-passphrase').fill(passphrase)
  await android.locator('#credentials-repeat').fill(passphrase)
  await android.locator('dialog[open] [type=submit]').click()
  const save = await waitNode(/resource-id="android:id\/button1"/)
  const filename = tree().match(
    /<node [^>]*text="(年轮凭据-WebDAV-[\d-]+\.json)"[^>]*class="android.widget.EditText"/,
  )?.[1]
  assert.ok(filename)
  tapNode(save)
  await expect(android.locator('dialog[open]')).toHaveCount(0, { timeout: 12000 })
  const backup = out + 'credentials-test.json'
  adb('pull', '/sdcard/Download/' + filename, backup)
  const before = cloud.calls.length
  await settings(web)
  await act(web, 'sync:manual').click()
  await web.context().setOffline(true)
  await web.locator('#credentials-upload').setInputFiles(backup)
  await web.locator('#credentials-passphrase').fill(passphrase)
  await web.locator('dialog[open] [type=submit]').click()
  await expect(web.locator('dialog[open]')).toContainText(cloud.username)
  await web.locator('dialog[open] [type=submit]').click()
  await expect(act(web, 'sync:restore')).toBeVisible()
  assert.equal(cloud.calls.length, before)
  await web.context().setOffline(false)
  await act(web, 'sync:restore').click()
  await stage(web, 'confirm')
  await act(web, 'sync:confirm').click()
  await stage(web, 'done')
  console.log('Android saved credentials exported via DocumentsUI and restored offline in Chromium')
}
async function restoreOnAndroid(android) {
  const before = cloud.calls.length
  await settings(web)
  await act(web, 'credentials:export').click()
  await web.locator('#credentials-passphrase').fill(passphrase)
  await web.locator('#credentials-repeat').fill(passphrase)
  const [download] = await Promise.all([
    web.waitForEvent('download'),
    web.locator('dialog[open] [type=submit]').click(),
  ])
  const backup = out + 'web-credentials-test.json'
  await download.saveAs(backup)
  await act(android, 'sync:delete').click()
  await android.locator('dialog.ask [type=submit]').click()
  await expect(act(android, 'webdav:connect')).toBeVisible()
  shell('cmd', 'connectivity', 'airplane-mode', 'enable')
  shell('svc', 'wifi', 'disable')
  await expect.poll(() => android.evaluate(() => navigator.onLine)).toBe(false)
  await pickJSON(android, backup, 'credentials:import')
  await android.locator('#credentials-passphrase').fill(passphrase)
  await android.locator('dialog[open] [type=submit]').click()
  await expect(android.locator('dialog[open]')).toContainText(cloud.username)
  await android.locator('dialog[open] [type=submit]').click()
  await expect(act(android, 'sync:restore')).toBeVisible()
  await online()
  assert.equal(cloud.calls.length, before)
  console.log(
    'Re-exported credentials from Chromium and restored offline via the Android document picker',
  )
}
async function sync(p, status = 'done') {
  await settings(p)
  await act(p, 'sync:now').click()
  await stage(p, status)
}
async function create(p, name, minutes) {
  await home(p)
  await p.locator('.nl-cell.chosen').click()
  await p.getByRole('button', { name: minutes + '分钟', exact: true }).click()
  await p.locator('[name=note]').fill(name)
  await p.locator('#nl-save-entry').click()
  await expect(p.locator('dialog[open]')).toHaveCount(0)
}
async function update(p, old, note = '') {
  await home(p)
  await p.locator('.nl-entry').filter({ hasText: old }).click()
  if (note) {
    await p.locator('[name=note]').fill(note)
    await p.locator('#nl-save-entry').click()
  } else {
    await p.getByLabel('删除这笔记录', { exact: true }).click()
    await p.locator('dialog.ask [type=submit]').click()
  }
  await expect(p.locator('dialog[open]')).toHaveCount(0)
}
const airplane = shell('settings', 'get', 'global', 'airplane_mode_on')
const wifi = shell('settings', 'get', 'global', 'wifi_on')
async function online() {
  shell('cmd', 'connectivity', 'airplane-mode', airplane === '1' ? 'enable' : 'disable')
  shell('svc', 'wifi', wifi === '1' ? 'enable' : 'disable')
  await web.context().setOffline(false)
}
let forwarded = false
try {
  cloud.server.listen(52827, '127.0.0.1')
  await once(cloud.server, 'listening')
  adb('reverse', '--no-rebind', port, port)
  forwarded = true
  await web.goto(urlBase + '/nianlun/')
  await total(web, 0)
  cold()
  await webView(async (android) => {
    await expect(android.locator('.nl-stream')).toContainText('音阶 1')
    // A test interrupted by loss of connectivity can leave these disposable
    // additions on the emulator. Remove just those entries before repeating.
    for (const note of ['安卓新录', '来自网页', '来自安卓', '网页新录']) {
      if (await android.locator('.nl-entry').filter({ hasText: note }).count())
        await update(android, note)
    }
    await total(android, 40)
    await prepare(android)
  })
  const previous = cloud.calls.length
  cold()
  await webView(async (android) => {
    await settings(android)
    assert.equal(cloud.calls.length, previous, 'Manual mode must stay offline after a cold start')
    await act(android, 'sync:test').click()
    await expect(android.locator('#nl-sync')).toContainText('未测试写入')
    assert.deepEqual(cloud.calls.slice(previous), ['PROPFIND 0'])
    await sync(android)
    console.log('Android Keystore credentials restored and tested without writing after process restart')
    const before = cloud.calls.length
    await home(web)
    await total(web, 40)
    console.log('SQLite → WebDAV → blank IndexedDB restored 40 minutes')
    // A fresh emulator can fall back to its cellular connection when Wi-Fi is off.
    shell('cmd', 'connectivity', 'airplane-mode', 'enable')
    shell('svc', 'wifi', 'disable')
    await web.context().setOffline(true)
    await expect.poll(() => android.evaluate(() => navigator.onLine)).toBe(false)
    await create(android, '安卓新录', 10)
    await create(web, '网页新录', 30)
    await online()
    await expect.poll(() => android.evaluate(() => navigator.onLine), { timeout: 15000 }).toBe(true)
    await delay(1200)
    assert.equal(cloud.calls.length, before, 'Manual mode must stay quiet on reconnection')
    await sync(android)
    await sync(web)
    await sync(android)
    for (const p of [android, web]) {
      await home(p)
      await total(p, 80)
      await expect(p.locator('.nl-entry')).toHaveCount(4)
    }
    console.log('Each end appended offline. Both report 80 minutes across four entries.')
    await update(android, '安卓新录', '来自安卓')
    await update(web, '安卓新录', '来自网页')
    await sync(web)
    await sync(android, 'review')
    const review = android.locator('.nl-cloud-review')
    await review.locator('label').filter({ hasText: '来自网页' }).click()
    await review.evaluate((e) => e.scrollIntoView({ block: 'center' }))
    await delay(600)
    shot('webdav-review')
    await act(android, 'sync:resolve').click()
    await stage(android, 'done')
    await sync(web)
    await home(web)
    await expect(web.locator('.nl-stream')).toContainText('来自网页')
    await update(web, '来自网页')
    await update(web, '网页新录')
    await sync(web)
    await sync(android)
    await home(android)
    await total(android, 40)
    await expect(android.locator('.nl-entry')).toHaveCount(2)
    console.log('Conflict choice and both deletions converged')
    await settings(android)
    await act(android, 'sync:disconnect').click()
    await android.locator('dialog.ask [type=submit]').click()
    await expect(android.locator('#nl-sync')).toContainText('未开启')
    await restoreOnAndroid(android)
  })
  cold()
  await webView(async (android) => {
    await total(android, 40)
    await settings(android)
    await expect(android.locator('#nl-sync')).toContainText('未开启')
    await expect(act(android, 'sync:manual')).toHaveAttribute('aria-pressed', 'true')
    await act(android, 'sync:restore').click()
    await stage(android, 'confirm')
    await act(android, 'sync:confirm').click()
    await stage(android, 'done')
    await act(android, 'sync:disconnect').click()
    await android.locator('dialog.ask [type=submit]').click()
    await stage(android, 'idle')
    assert.deepEqual(cloud.errors, [])
    await act(android, 'sync:auto').click()
    await expect(act(android, 'sync:auto')).toHaveAttribute('aria-pressed', 'true')
  })
  console.log('Manual sync and disconnected state persisted on Android cold start.')
} finally {
  if (forwarded) adb('reverse', '--remove', port)
  cloud.stop()
  await online().catch(() => {})
  await browser.close()
  server.closeAllConnections()
  server.close()
}
