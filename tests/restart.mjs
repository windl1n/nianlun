// A fresh browser process each time, with the same disposable local profile.
// Shut down the HTTP server entirely before the second and third launches.
import { chromium, firefox, webkit, expect } from '@playwright/test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempDisposableSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { staticSite } from './e2e/serve.mjs'

const engine = process.argv[2] || 'chromium'
const launcher = { chromium, firefox, webkit }[engine]
assert.ok([chromium, firefox, webkit].includes(launcher), 'Unknown test browser')
const chrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const executablePath = process.env.CHROME_BIN || (existsSync(chrome) ? chrome : undefined)
const base = resolve('artifacts/pwa')
mkdirSync(base, { recursive: true })
const profile = mkdtempDisposableSync(join(base, 'restart-'))
const server = staticSite()
async function stop() {
  if (!server.listening) return
  await new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()))
    server.closeAllConnections()
  })
}

async function launch(url, phase) {
  const context = await launcher.launchPersistentContext(profile.path, {
    executablePath: launcher === chromium ? executablePath : undefined,
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
    headless: true,
  })
  try {
    const p = await context.newPage()
    const errors = []
    p.on('pageerror', (e) => errors.push(e.message))
    p.setDefaultTimeout(15000)
    await p.clock.install({ time: new Date('2026-12-13T16:00:00+08:00') })
    if (phase) {
      assert.equal(server.listening, false)
      await context.setOffline(true)
    }
    const response = await p.goto(url + (phase === 2 ? 'index.html?launch=pwa#/home' : ''))
    assert.equal(response?.status(), 200)
    if (phase && launcher === chromium) assert.equal(response.fromServiceWorker(), true)
    await p.waitForFunction(() => !!navigator.serviceWorker.controller)
    const act = (key) => p.locator('[data-act="' + key + '"]:visible').first()
    const sum = p.locator('.nl-table-row.foot .nl-sum')
    const write = async (note) => {
      await p.getByRole('button', { name: '20分钟', exact: true }).click()
      await p.locator('dialog [name=note]').fill(note)
      await p.locator('#nl-save-entry').click()
      await expect(p.locator('dialog[open]')).toHaveCount(0)
    }
    await expect(sum).toHaveText(String(phase * 20))
    if (phase) await expect(p.locator('.nl-stream')).toContainText('联网第一笔')
    if (!phase) {
      await act('quick').click()
      await p.locator('[name=name]').fill('练琴')
      await p.locator('dialog[open] [type=submit]').click()
      await write('联网第一笔')
      await expect(sum).toHaveText('20')
      await act('page:settings').click()
      await expect(p.getByText('离线资源已就绪')).toBeVisible()
    } else if (phase === 1) {
      await p.locator('.nl-cell.chosen').click()
      await write('离线第二笔')
      await expect(sum).toHaveText('40')
    } else {
      await expect(p.locator('.nl-stream')).toContainText('离线第二笔')
      await expect(p.locator('.nl-entry')).toHaveCount(2)
    }
    assert.deepEqual(errors, [])
    console.log(engine, 'launch', phase + 1, 'verified', phase ? 'server stopped' : 'first run')
  } finally {
    await context.close()
  }
}
try {
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const url = 'http://127.0.0.1:' + server.address().port + '/nianlun/'
  await launch(url, 0)
  await stop()
  await launch(url, 1)
  await launch(url, 2)
  console.log('Cold restart 20 → 40. Second offline relaunch restored both notes. No OS install.')
} finally {
  await stop()
  profile.remove()
}
