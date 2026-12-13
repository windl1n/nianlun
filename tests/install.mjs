// A real, non-incognito **temporary** profile. No install click, shortcuts,
// sign-in, OS registration or interaction with a user browser profile.
import { chromium } from '@playwright/test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { staticSite } from './e2e/serve.mjs'

const chrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
// Long Windows profile paths can make CacheStorage.open fail. Leave the
// temporary profile creation and cleanup to Playwright under our workspace.
const temp = resolve('artifacts/pwa')
mkdirSync(temp, { recursive: true })
process.env.TMPDIR = process.env.TMP = process.env.TEMP = temp
const executablePath = process.env.CHROME_BIN || (existsSync(chrome) ? chrome : undefined)
const server = staticSite()
await new Promise((resolve, reject) => {
  server.once('error', reject)
  server.listen(0, '127.0.0.1', resolve)
})
let browser
try {
  browser = await chromium.launchPersistentContext('', {
    headless: true,
    executablePath,
    locale: 'zh-CN',
  })
  browser.setDefaultTimeout(15000)
  const p = await browser.newPage()
  await p.addInitScript(() =>
    window.addEventListener('beforeinstallprompt', (e) => (window.installOffered = e.isTrusted)),
  )
  await p.goto('http://127.0.0.1:' + server.address().port + '/nianlun/')
  await p.waitForFunction(() => !!navigator.serviceWorker.controller)
  const devtools = await browser.newCDPSession(p)
  const { installabilityErrors } = await devtools.send('Page.getInstallabilityErrors')
  assert.deepEqual(installabilityErrors, [])
  assert.equal((await devtools.send('Page.getAppId')).appId, new URL('/nianlun/', p.url()).href)
  await p.locator('[data-act="page:settings"]:visible').click()
  await p.waitForFunction(() => window.installOffered, undefined, { timeout: 12000 })
  await p.getByRole('button', { name: '安装应用' }).waitFor()
  console.log('Installability check passed. Trusted install prompt available. No OS install performed.')
} finally {
  await browser?.close()
  server.closeAllConnections()
  server.close()
}
