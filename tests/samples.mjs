// Run after node scripts/samples.mjs. Restore each download into its own
// blank browser profile. No development server or existing journal is used.
import { chromium, expect } from '@playwright/test'
import { existsSync, readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { listenLocal, staticSite } from './e2e/serve.mjs'

const root = 'artifacts/samples/'
const samples = [
  ['piano-40', 40, 40],
  ['week-170', 130, 170],
  ['prototype-v1', 710, 1250],
  ['migrated-v2', 710, 1250],
]
const path = (name) => root + 'sample-' + name + '.json'
const data = (name) => readFileSync(path(name), 'utf8')
const manifest = readFileSync(root + 'SHA256SUMS.txt', 'utf8')
  .trimEnd()
  .split(/\r?\n/)
const errors = []
const chrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const executablePath = process.env.CHROME_BIN || (existsSync(chrome) ? chrome : undefined)
const act = (p, name) =>
  p
    .locator('[data-act="' + name + '"]:visible')
    .first()
    .click()
const sorted = (rows) => [...rows].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))

async function submit(p, legacy = false) {
  const dialog = p.locator('dialog[open]')
  await expect(dialog).toContainText(legacy ? '原型文件可能包含示例记录' : 'SHA-256 一致', {
    timeout: 30000,
  })
  await dialog.locator('[type=submit]').click()
  await expect(dialog).toHaveCount(0)
}

async function verify(p, name, week, month) {
  await act(p, 'page:home')
  const res = await p.reload()
  assert.ok(res.fromServiceWorker())
  await expect(p.locator('.nl-table-row.foot .nl-sum')).toHaveText(String(week))
  await act(p, 'page:ring')
  if (name === 'prototype-v1' || name === 'migrated-v2') {
    await act(p, 'mode:year')
    await expect(p.locator('.nl-fraction')).toHaveAttribute('data-total', '19450')
  }
  await act(p, 'mode:month')
  await expect(p.locator('.nl-fraction')).toHaveAttribute('data-total', String(month))
  if (name === 'piano-40') {
    await act(p, 'weight:e')
    await expect(p.locator('.nl-fraction')).toHaveAttribute('data-total', '36')
  }
  await act(p, 'page:settings')
  const [download] = await Promise.all([p.waitForEvent('download'), act(p, 'download')])
  const actual = JSON.parse(readFileSync(await download.path(), 'utf8'))
  const expected = JSON.parse(data(name === 'prototype-v1' ? 'migrated-v2' : name))
  assert.deepEqual(sorted(actual.rows), sorted(expected.rows))
}

// Padding is whitespace outside the signed JSON object. This measures the
// byte limit and the failure path, not the cost of millions of distinct rows.
async function checkSize(p) {
  const max = 64 * 1024 * 1024
  async function choose(size) {
    const bytes = await p.locator('#nl-upload').evaluate(
      (input, { text, size }) => {
        const content = new Blob([text])
        const padding = new Uint8Array(size - content.size).fill(32)
        const file = new File([content, padding], 'size.json', { type: 'application/json' })
        const transfer = new DataTransfer()
        transfer.items.add(file)
        input.files = transfer.files
        input.dispatchEvent(new Event('change', { bubbles: true }))
        return file.size
      },
      { text: data('week-170'), size },
    )
    assert.equal(bytes, size)
  }
  await choose(max + 1)
  await expect(p.getByRole('alert')).toContainText('文件超过 64 MB')
  await expect(p.locator('dialog[open]')).toHaveCount(0)
  await verify(p, 'piano-40', 40, 40)
  await choose(max)
  await submit(p)
  await verify(p, 'week-170', 130, 170)
  await act(p, 'recovery')
  const dialog = p.locator('dialog[open]')
  await expect(dialog).toContainText('2 笔')
  await dialog.locator('[type=submit]').click()
  await expect(dialog).toHaveCount(0)
  await verify(p, 'piano-40', 40, 40)
  console.log('64 MiB + 1 rejected with original intact, 64 MiB accepted, recovery verified')
}

const server = staticSite('dist', '/nianlun/', true)
const origin = await listenLocal(server)
try {
  const browser = await chromium.launch({ executablePath })
  try {
    for (const [name, week, month] of samples) {
      const hash = createHash('sha256')
        .update(readFileSync(path(name)))
        .digest('hex')
      assert.ok(manifest.includes(hash + '  sample-' + name + '.json'))
      const ctx = await browser.newContext({
        timezoneId: 'Asia/Shanghai',
        locale: 'zh-CN',
        reducedMotion: 'reduce',
      })
      const p = await ctx.newPage()
      p.setDefaultTimeout(15000)
      p.on('pageerror', (error) => errors.push(error.message))
      await p.clock.install({ time: new Date('2026-12-13T18:00:00+08:00') })
      await p.goto(origin + '/nianlun/')
      await expect(p.locator('.nl-table-row.foot .nl-sum')).toHaveText('0')
      await p.evaluate(async () => {
        await navigator.serviceWorker.ready
      })
      await ctx.setOffline(true)
      await act(p, 'page:settings')
      await p.locator('#nl-upload').setInputFiles(path(name))
      await submit(p, name === 'prototype-v1')
      await verify(p, name, week, month)
      console.log(name, 'offline restore, week and month matched, all versions unchanged')
      if (name === 'piano-40' && process.argv.includes('--limits')) await checkSize(p)
      await ctx.close()
    }
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
  }
} finally {
  server.closeAllConnections()
  server.close()
}
