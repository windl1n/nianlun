// Explicitly opt in on a machine where temporary OS registration is allowed.
// Never reuse a personal Chrome profile or a URL provided by the environment.
import { chromium, expect } from '@playwright/test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempDisposableSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { staticSite } from './e2e/serve.mjs'

const mode = process.argv[2]
assert.ok(mode === '--probe' || mode === '--install-test', 'Use --probe or opt in with --install-test')
const chrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const executablePath = process.env.CHROME_BIN || (existsSync(chrome) ? chrome : undefined)
assert.ok(executablePath, 'Use a full Chrome installation')
const root = resolve('artifacts/pwa')
mkdirSync(root, { recursive: true })
const profile = mkdtempDisposableSync(join(root, 'install-'))
const server = staticSite()
let context, cdp, manifestId
let pending = false
async function open() {
  context = await chromium.launchPersistentContext(profile.path, {
    executablePath,
    headless: true,
    viewport: null,
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
  })
  context.setDefaultTimeout(15000)
  const blank = context.pages()[0] || (await context.newPage())
  cdp = await context.newCDPSession(blank)
  console.log('Isolated profile', (await cdp.send('Browser.getVersion')).product)
}
async function stop() {
  if (!server.listening) return
  await new Promise((resolve, reject) => {
    server.close((e) => (e ? reject(e) : resolve()))
    server.closeAllConnections()
  })
}
async function installed() {
  try {
    await cdp.send('PWA.getOsAppState', { manifestId })
    return true
  } catch (error) {
    if (/Unknown web-app manifest id|web app (?:is )?not installed/i.test(error.message)) return false
    throw error
  }
}
async function launch(allowPreference = false) {
  const previous = new Set(context.pages())
  const { targetId } = await cdp.send('PWA.launch', { manifestId })
  assert.ok(targetId)
  let page
  await expect
    .poll(
      async () => {
        for (const window of context.pages()) {
          if (previous.has(window) || !window.url().startsWith(manifestId)) continue
          page = window
          return true
        }
        return false
      },
      { timeout: 15000 },
    )
    .toBe(true)
  await page.locator('.nl-week').waitFor()
  const mode = await page.evaluate(() =>
    ['standalone', 'browser', 'minimal-ui'].find((m) => matchMedia('(display-mode: ' + m + ')').matches),
  )
  console.log('PWA.launch window mode', mode)
  if (mode === 'browser' && allowPreference) {
    // CDP may default to opening an installed app in a tab. Change only
    // this test app's setting in this isolated test profile.
    await page.close()
    await cdp.send('PWA.changeAppUserSettings', { manifestId, displayMode: 'standalone' })
    console.log('Selected standalone in the temporary app settings')
    return launch()
  }
  assert.equal(mode, 'standalone')
  await page.waitForFunction(() => !!navigator.serviceWorker.controller)
  return page
}
const sum = (p) => p.locator('.nl-table-row.foot .nl-sum')
async function write(p, note) {
  await p.getByRole('button', { name: '20分钟', exact: true }).click()
  await p.locator('dialog [name=note]').fill(note)
  await p.locator('#nl-save-entry').click()
  await expect(p.locator('dialog[open]')).toHaveCount(0)
}

try {
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  manifestId = 'http://127.0.0.1:' + server.address().port + '/nianlun/'
  await open()
  const page = await context.newPage()
  await page.goto(manifestId)
  await page.waitForFunction(() => !!navigator.serviceWorker.controller)
  const tab = await context.newCDPSession(page)
  const manifest = await tab.send('Page.getAppManifest')
  assert.equal(manifest.url, manifestId + 'manifest.webmanifest')
  const { appId } = await tab.send('Page.getAppId')
  console.log('Chrome manifest id', appId, 'scope', manifest.parsed?.scope)
  assert.equal(appId, manifestId)
  assert.deepEqual((await tab.send('Page.getInstallabilityErrors')).installabilityErrors, [])
  assert.equal(await installed(), false)
  console.log('Verified manifest, no existing registration')
  if (mode === '--install-test') {
    // Retain a local recovery record only if uninstallation cannot be verified.
    writeFileSync(join(profile.path, 'test-manifest.txt'), manifestId)
    pending = true
    await tab.send('PWA.install', { manifestId })
    await page.close()
    assert.equal(await installed(), true)
    console.log('PWA.install verified by PWA.getOsAppState')
    const app = await launch(true)
    await expect(sum(app)).toHaveText('0')
    await app.locator('[data-act="quick"]:visible').first().click()
    await app.locator('[name=name]').fill('练琴')
    await app.locator('dialog[open] [type=submit]').click()
    await write(app, '独立窗口第一笔')
    await expect(sum(app)).toHaveText('20')
    console.log('Installed standalone window saved 20 minutes')
    await app.close()
    await context.close()
    context = undefined
    await stop()
    await open()
    assert.equal(await installed(), true)
    await context.setOffline(true)
    const offline = await launch()
    await expect(sum(offline)).toHaveText('20')
    await expect(offline.locator('.nl-stream')).toContainText('独立窗口第一笔')
    await offline.locator('.nl-cell.chosen').click()
    await write(offline, '断服第二笔')
    await expect(sum(offline)).toHaveText('40')
    await offline.close()
    const again = await launch()
    await expect(sum(again)).toHaveText('40')
    await expect(again.locator('.nl-stream')).toContainText('断服第二笔')
    await again.screenshot({ path: join(root, 'standalone-offline.png') })
    console.log('Installed offline cold restart, 20 → 40 and standalone relaunch verified')
    await again.close()
    await context.setOffline(false)
  }
} finally {
  try {
    if (pending) {
      if (!context) await open()
      if (await installed()) await cdp.send('PWA.uninstall', { manifestId })
      assert.equal(await installed(), false)
      pending = false
      console.log('Verified registration absent after cleanup')
    }
  } finally {
    await context?.close()
    await stop()
    if (!pending) {
      profile.remove()
      console.log('Temporary profile removed')
    } else console.error('Retained isolated profile for cleanup:', profile.path)
  }
}
