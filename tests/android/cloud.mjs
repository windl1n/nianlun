// App and database are real. Authentication and network responses are simulated.
import { chromium, expect } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { listenLocal, staticSite } from '../e2e/serve.mjs'
import { GoogleMock } from '../e2e/mockGoogle.ts'
import { act, cold, webView, shot, shell, out } from './device.mjs'
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'

const dir = out + 'test-web'
execFileSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--outDir', dir], {
  env: {
    ...process.env,
    NIANLUN_BASE: '/nianlun/',
    VITE_GOOGLE_CLIENT_ID: '7777-cross.apps.googleusercontent.com',
  },
})
const cloud = new GoogleMock()
const chrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const server = staticSite(dir, '/nianlun/', true)
const urlBase = await listenLocal(server)
const browser = await chromium.launch({
  executablePath: process.env.CHROME_BIN || (existsSync(chrome) ? chrome : undefined),
})
const web = await browser.newPage({ timezoneId: 'UTC', locale: 'zh-CN' })
const home = async (p) => act(p, 'page:home').click()
const settings = async (p) => act(p, 'page:settings').click()
const total = (p, t) => expect(p.locator('.nl-table-row.foot .nl-sum')).toHaveText(String(t))
const stage = (p, s) =>
  expect(p.locator('.nl-drive')).toHaveAttribute('data-stage', s, { timeout: 9000 })
async function login(p) {
  await settings(p)
  if (await p.locator('#nl-sync[data-provider="s3"]').count()) await act(p, 'sync:drive').click()
  const linked = await act(p, 'drive:disconnect').isVisible()
  await act(p, 'drive:authorize').click()
  if (!linked) {
    await stage(p, 'confirm')
    await act(p, 'drive:confirm').click()
  }
  await stage(p, 'done')
}
async function sync(p, status = 'done') {
  await settings(p)
  await act(p, 'drive:sync').click()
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
try {
  await cloud.intercept(web)
  await web.goto(urlBase + '/nianlun/')
  await total(web, 0)
  cold()
  await webView(async (android) => {
    await cloud.emulator(android)
    await expect(android.locator('.nl-stream')).toContainText('音阶 1')
    // Reject the active token once. A renewal may obtain a token silently,
    // but must never open the system chooser without a user action.
    await android.evaluate(() => {
      const invoke = window.Capacitor.nativePromise.bind(window.Capacitor)
      const send = window.fetch.bind(window)
      const calls = []
      window.qaRenewal = calls
      window.Capacitor.nativePromise = (plugin, method, options) => {
        if (plugin === 'NianlunDriveAuth' && window.qaTrackAuth) calls.push([method, options])
        return invoke(plugin, method, options)
      }
      window.fetch = (input, options) => {
        if (!window.qaRejectOnce || !String(input).startsWith('https://www.googleapis.com/'))
          return send(input, options)
        window.qaRejectOnce = false
        window.fetch = send
        return Promise.resolve(new Response('', { status: 401 }))
      }
    })
    await login(android)
    await login(web)
    await android.evaluate(() => {
      window.qaTrackAuth = true
      window.qaRejectOnce = true
    })
    await sync(android)
    const renewal = await android.evaluate(() => window.qaRenewal)
    assert.deepEqual(
      renewal.map(([action]) => action),
      ['clear', 'authorize'],
    )
    assert.deepEqual(renewal[1][1], { interactive: false, selectAccount: false })
    console.log('Expired Android authorization was renewed without a chooser')
    for (const p of [android, web]) {
      await act(p, 'sync:manual').click()
      await expect(act(p, 'sync:manual')).toHaveAttribute('aria-pressed', 'true')
    }
    const before = cloud.calls.length
    await home(web)
    await total(web, 40)
    console.log('SQLite → simulated Drive → blank IndexedDB restored 40 minutes')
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
    shot('drive-mock-review')
    await act(android, 'drive:resolve').click()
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
    await act(android, 'drive:disconnect').click()
    await android.locator('dialog.ask [type=submit]').click()
    await expect(android.locator('.nl-drive')).toContainText('未开启')
    assert.deepEqual(cloud.errors, [])
  })
  cold()
  await webView(async (android) => {
    await total(android, 40)
    await settings(android)
    await expect(android.locator('.nl-drive')).toContainText('未开启')
    await expect(act(android, 'sync:manual')).toHaveAttribute('aria-pressed', 'true')
    await act(android, 'sync:auto').click()
    await expect(act(android, 'sync:auto')).toHaveAttribute('aria-pressed', 'true')
  })
  console.log(
    'Manual sync and disconnected state persisted on Android cold start. No actual Google calls.',
  )
} finally {
  await online().catch(() => {})
  await browser.close()
  server.closeAllConnections()
  server.close()
}
