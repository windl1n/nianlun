// Smoke-test the documented Vite preview entry point with a new Chrome
// profile. A fixed busy port must fail instead of opening somebody else's app.
import { preview } from 'vite'
import { chromium, expect } from '@playwright/test'
import { existsSync } from 'node:fs'
import assert from 'node:assert/strict'

const chrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const executablePath = process.env.CHROME_BIN || (existsSync(chrome) ? chrome : undefined)
const url = 'http://localhost:4173/nianlun/'
const server = await preview({ preview: { open: false } })
try {
  assert.deepEqual(server.httpServer.address(), { address: '127.0.0.1', family: 'IPv4', port: 4173 })
  const browser = await chromium.launch({ executablePath, headless: true })
  try {
    const ctx = await browser.newContext({ timezoneId: 'Asia/Shanghai', locale: 'zh-CN' })
    const unexpected = new Set()
    const errors = []
    ctx.on('request', (request) => {
      const target = new URL(request.url())
      if (/(^|\.)(google|googleapis|gstatic|googleusercontent)\.com$/.test(target.hostname)) {
        unexpected.add(target.origin)
      }
    })
    const p = await ctx.newPage()
    p.on('pageerror', (e) => errors.push(e.message))
    p.setDefaultTimeout(12000)
    await p.clock.install({ time: new Date('2026-12-13T19:30:00+08:00') })
    const first = await p.goto(url + '#/settings')
    assert.equal(first.status(), 200)
    await expect(p.getByText('离线资源已就绪')).toBeVisible({ timeout: 10000 })
    const info = await p.evaluate(async () => {
      const registration = await navigator.serviceWorker.ready
      const href = document.querySelector('link[rel=manifest]').href
      const manifest = await (await fetch(href)).json()
      return {
        scope: registration.scope,
        worker: registration.active.scriptURL,
        start: new URL(manifest.start_url, href).href,
        id: new URL(manifest.id, location.origin).href,
      }
    })
    assert.deepEqual(info, { scope: url, worker: url + 'sw.js', start: url, id: url })
    await ctx.setOffline(true)
    const home = await p.goto(url + 'index.html?launch=pwa#/home')
    assert.ok(home.fromServiceWorker())
    await p.getByText('先看看示例手记').click()
    await expect(p.locator('.nl-table-row.foot .nl-sum')).toHaveText('710')
    await p.locator('[data-act="page:ring"]:visible').first().click()
    await expect(p.locator('.nl-fraction')).toHaveAttribute('data-total', '19450')
    const refreshed = await p.reload()
    assert.ok(refreshed.fromServiceWorker())
    assert.equal(new URL(p.url()).hash, '#/ring')
    await expect(p.locator('.nl-fraction')).toHaveAttribute('data-total', '0')
    assert.deepEqual(errors, [])
    assert.deepEqual([...unexpected], [])
    console.log('Verified Vite preview at', url, 'including offline navigation and isolated demo')
  } finally {
    await browser.close()
  }
} finally {
  await server.close()
}
