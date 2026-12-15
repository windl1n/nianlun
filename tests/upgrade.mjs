// Optional integration test using archived web assets.
// Serve both real builds from the same transient origin without copying files.
import { chromium, expect } from '@playwright/test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { listenLocal, staticSite } from './e2e/serve.mjs'

const previous = process.argv[2] || '.tools/previous03/dist'
const previousVersion = process.argv[3] || '0.3.0'
assert.ok(
  ['0.3.0', '0.4.0', '0.4.1', '0.5.0', '0.5.1'].includes(previousVersion),
  'Unknown previous build',
)
const mobile = previousVersion !== '0.3.0'
const previousDatabase = previousVersion === '0.3.0' ? 1 : 2
const current = 'dist'
for (const site of [previous, current])
  for (const name of ['index.html', 'sw.js'])
    assert.ok(existsSync(join(site, name)), 'Build both sites first: ' + site)
const { version } = JSON.parse(await readFile('package.json', 'utf8'))
let origin = staticSite(previous)
const server = createServer((req, res) => origin.emit('request', req, res))
const urlBase = await listenLocal(server)
let browser
try {
  const chrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
  browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN || (existsSync(chrome) ? chrome : undefined),
  })
  const context = await browser.newContext({ locale: 'zh-CN', timezoneId: 'Asia/Shanghai' })
  context.setDefaultTimeout(12000)
  const url = urlBase + '/nianlun/'
  const p = await context.newPage()
  if (mobile) await p.setViewportSize({ width: 390, height: 844 })
  const buttonGap = async () => {
    const fab = p.locator('.nl-fab')
    await expect(fab).toHaveCSS('opacity', '1')
    return fab.evaluate((button) =>
      Math.round(
        document.querySelector('nav').getBoundingClientRect().top -
          button.getBoundingClientRect().bottom,
      ),
    )
  }
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  const today = new Date('2026-12-13T15:00:00+08:00')
  await p.clock.install({ time: today })
  const act = (k) => p.locator('[data-act="' + k + '"]:visible').first()
  const amount = p.locator('.nl-table-row.foot .nl-sum')
  const exportRows = async () => {
    const [download] = await Promise.all([p.waitForEvent('download'), act('download').click()])
    return JSON.parse(await readFile(await download.path(), 'utf8'))
  }
  const databaseVersion = () =>
    p.evaluate(
      () =>
        new Promise((resolve, reject) => {
          const op = indexedDB.open('nianlun-journal')
          op.onerror = () => reject(op.error)
          op.onsuccess = () => {
            resolve(op.result.version)
            op.result.close()
          }
        }),
    )
  const write = async (note) => {
    await p.getByRole('button', { name: '20分钟', exact: true }).click()
    await p.locator('dialog [name=note]').fill(note)
    await p.locator('#nl-save-entry').click()
    await expect(p.locator('dialog[open]')).toHaveCount(0)
  }
  await p.goto(url)
  await p.waitForFunction(() => !!navigator.serviceWorker.controller)
  assert.equal(await databaseVersion(), previousDatabase)
  if (previousVersion === '0.4.0')
    assert.ok((await buttonGap()) < 0, 'Expected the old overlapping button')
  if (previousVersion === '0.4.1') await expect.poll(buttonGap).toBe(14)
  await act('quick').click()
  await p.locator('[name=name]').fill('练琴')
  await p.locator('dialog[open] [type=submit]').click()
  await write('旧版第一笔')
  await p.locator('.nl-cell.chosen').click()
  await write('旧版第二笔')
  await expect(amount).toHaveText('40')
  await act('page:settings').click()
  await expect(p.locator('.nl-version')).toContainText('v' + previousVersion)
  const old = await exportRows()
  assert.equal(old.rows.filter((v) => v.value?.kind === 'entry').length, 2)
  origin = staticSite(current)
  await p.getByRole('button', { name: '检查更新' }).click()
  await p.getByRole('button', { name: '立即更新' }).click()
  await expect(p.locator('.nl-version')).toContainText('v' + version, { timeout: 15000 })
  await expect(p.getByText('离线资源已就绪')).toBeVisible()
  assert.equal(await databaseVersion(), 2)
  const migrated = await exportRows()
  assert.equal(migrated.sha256.length, 64)
  assert.deepEqual(migrated.rows, old.rows)
  await act('page:home').click()
  await expect(amount).toHaveText('40')
  // The transform finishes 60 ms after opacity, so wait for the resting position.
  if (mobile) await expect.poll(buttonGap).toBe(14)
  await context.setOffline(true)
  await p.reload()
  await expect(amount).toHaveText('40')
  if (mobile) await expect.poll(buttonGap).toBe(14)
  await p.locator('.nl-cell.chosen').click()
  await write('离线新笔')
  await p.reload()
  await expect(amount).toHaveText('60')
  for (const note of ['旧版第一笔', '旧版第二笔', '离线新笔'])
    await expect(p.locator('.nl-stream')).toContainText(note)
  await act('page:settings').click()
  const final = await exportRows()
  assert.equal(final.rows.length, old.rows.length + 1)
  for (const v of old.rows)
    assert.deepEqual(
      final.rows.find((r) => r.key === v.key),
      v,
    )
  assert.deepEqual(errors, [])
  console.log(
    `Chrome: ${previousVersion} →`,
    version,
    `via worker, IndexedDB ${previousDatabase} → 2. Offline 40 → 60. All old entities and vector clocks intact.`,
  )
} finally {
  await browser?.close()
  server.closeAllConnections()
  server.close()
}
