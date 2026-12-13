import { test, expect, nav, act, dialog, submit, restoreJSON, record, file, sum, demo } from './fixtures'
import { GoogleMock } from './mockGoogle'
import { entry, fixture } from '../fixtures'
import { exportFile } from '../../src/domain/backup'
import { staticSite } from './serve.mjs'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import type { AddressInfo } from 'node:net'
import type { Page } from '@playwright/test'

test.describe.configure({ mode: 'default', timeout: 55000 })
let site: ReturnType<typeof staticSite>, url: string

test.beforeAll(async ({}, info) => {
  // Each worker owns its output directory. No test writes to shared dist/.
  const root = info.outputPath('oauth-web')
  await promisify(execFile)(
    process.execPath,
    ['node_modules/vite/bin/vite.js', 'build', '--bypass-lock', '--outDir', root],
    {
      env: {
        ...process.env,
        VITE_GOOGLE_CLIENT_ID: '7777-integration.apps.googleusercontent.com',
        NIANLUN_BASE: '/nianlun/',
      },
    },
  )
  site = staticSite(root, '/nianlun/', true)
  await new Promise<void>((resolve) => site.listen(0, '127.0.0.1', resolve))
  url = 'http://127.0.0.1:' + (site.address() as AddressInfo).port + '/nianlun/'
})
test.afterAll(() => {
  site?.closeAllConnections()
  site?.close()
})
const panel = (p: Page) => p.locator('.nl-drive')
const stage = (p: Page, s: string) => expect(panel(p)).toHaveAttribute('data-stage', s)
const driveAction = (p: Page, key: string) => act(p, 'drive:' + key).click()
async function start(p: Page, cloud: GoogleMock, fill = true) {
  await cloud.intercept(p)
  await p.clock.install({ time: new Date('2026-12-13T15:00:00+08:00') })
  const response = await p.goto(url)
  expect(response?.headers()['content-security-policy']).toContain(
    "connect-src 'self' http://127.0.0.1:*",
  )
  await expect(sum(p)).toHaveText('0')
  if (fill) await restoreJSON(p, exportFile(fixture([entry('original', { note: '音阶' })])))
  await nav(p, 'settings')
}
async function grant(p: Page) {
  const authorize = act(p, 'drive:authorize')
  if ((await authorize.innerText()) === '准备授权') {
    await authorize.click()
    await expect(authorize).not.toHaveText('准备授权')
  }
  await authorize.click()
}
async function confirm(p: Page, state = 'done') {
  await stage(p, 'confirm')
  await expect(panel(p)).toContainText('tester@example.test')
  await driveAction(p, 'confirm')
  await stage(p, state)
}
async function link(p: Page) {
  await grant(p)
  await confirm(p)
}
async function sync(p: Page, state = 'done') {
  await nav(p, 'settings')
  await driveAction(p, 'sync')
  await stage(p, state)
}
async function unlink(p: Page) {
  await nav(p, 'settings')
  await driveAction(p, 'disconnect')
  await submit(p)
  await expect(act(p, 'drive:disconnect')).toHaveCount(0)
  await expect(panel(p)).toContainText('未开启')
}
async function change(p: Page, note: string) {
  await nav(p, 'home')
  await act(p, 'edit:original').click()
  await dialog(p).locator('[name=note]').fill(note)
  await submit(p)
  await expect(dialog(p)).toHaveCount(0)
}
test('不主动关联不访问 Google，授权可取消、需确认，断开及账号隔离，备份和缓存无令牌', async ({
  page: p,
}) => {
  const cloud = new GoogleMock()
  await start(p, cloud, false)
  await nav(p, 'home')
  await demo(p)
  await nav(p, 'settings')
  await expect(panel(p)).toHaveCount(0)
  await act(p, 'demo').click()
  await restoreJSON(p, exportFile(fixture([entry('original')])))
  await nav(p, 'settings')
  expect(cloud.calls).toEqual([])
  await grant(p)
  await stage(p, 'confirm')
  expect(cloud.calls).toEqual(['sdk', 'GET /drive/v3/about'])
  await driveAction(p, 'cancel')
  expect(cloud.files.size).toBe(0)
  await link(p)
  expect(cloud.files.size).toBe(1)
  const text = await file(p)
  expect(text).not.toContain(cloud.token)
  expect(text).not.toContain('tester@example.test')
  const stored = await p.evaluate(async () => {
    const names = await caches.keys()
    const paths = (
      await Promise.all(names.map(async (n) => (await (await caches.open(n)).keys()).map((r) => r.url)))
    ).flat()
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open('nianlun-journal')
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
    const contents = await Promise.all(
      Array.from(
        db.objectStoreNames,
        (n) =>
          new Promise((resolve) => {
            const req = db.transaction(n).objectStore(n).getAll()
            req.onsuccess = () => resolve(req.result)
          }),
      ),
    )
    db.close()
    return JSON.stringify([paths, contents, localStorage, sessionStorage])
  })
  expect(stored).not.toMatch(/googleapis\.com|accounts\.google|tester@example|in-memory-test-grant/)
  await unlink(p)
  const before = cloud.calls.length
  await change(p, '已断开')
  await p.clock.fastForward(120000)
  expect(cloud.calls).toHaveLength(before)
  cloud.account = 'other'
  await nav(p, 'settings')
  await grant(p)
  await stage(p, 'error')
  await expect(panel(p)).toContainText('另一个 Google 账号')
  expect(cloud.calls.slice(before)).toEqual(['GET /drive/v3/about'])
  expect(cloud.writes).toBe(1)
  expect(cloud.errors).toEqual([])
})
test('两端离线各自新增、幂等、并发修改、删除冲突，选择后收敛', async ({ page: p, browser }) => {
  const cloud = new GoogleMock()
  const second = await browser.newContext({
    timezoneId: 'Asia/Shanghai',
    viewport: { width: 360, height: 740 },
    colorScheme: 'dark',
  })
  try {
    const b = await second.newPage()
    await start(p, cloud)
    await link(p)
    await start(b, cloud, false)
    await link(b)
    for (const [app, minute] of [
      [p, 10],
      [b, 30],
    ] as const) {
      await app.context().setOffline(true)
      await nav(app, 'home')
      await expect(sum(app)).toHaveText('20')
      await app.locator('.nl-table-row').filter({ hasText: '练琴' }).locator('.nl-cell.chosen').click()
      await record(app, minute, minute + ' min')
    }
    for (const app of [p, b]) {
      await nav(app, 'settings')
      await app.context().setOffline(false)
      await expect(panel(app)).toContainText('已关联', { timeout: 9000 })
    }
    await sync(p)
    await sync(b)
    const n = cloud.writes
    await sync(p)
    await sync(b)
    expect(cloud.writes).toBe(n)
    expect(cloud.files.size).toBe(2)
    for (const app of [p, b]) {
      await nav(app, 'home')
      await expect(sum(app)).toHaveText('60')
      await expect(app.locator('.nl-entry')).toHaveCount(3)
    }
    await change(p, '端甲')
    await change(b, '端乙')
    await sync(p)
    await sync(b, 'review')
    await expect(panel(b)).toContainText('端甲')
    await expect(panel(b)).toContainText('端乙')
    await expect(act(b, 'drive:resolve')).toBeDisabled()
    await panel(b).locator('label').filter({ hasText: '端乙' }).click()
    if (process.env.NIANLUN_REVIEW) {
      await b.locator('.nl-cloud-review').evaluate((el) => el.scrollIntoView({ block: 'center' }))
      await b.screenshot({ path: 'artifacts/review/conflict.png' })
    }
    await driveAction(b, 'resolve')
    await stage(b, 'done')
    await sync(p)
    await nav(p, 'home')
    await expect(act(p, 'edit:original')).toContainText('端乙')
    await act(p, 'edit:original').click()
    await p.getByLabel('删除这笔记录', { exact: true }).click()
    await submit(p)
    await change(b, '另一个编辑')
    await sync(p)
    await sync(b, 'review')
    await panel(b).locator('label').filter({ hasText: '已删除' }).click()
    await driveAction(b, 'resolve')
    await stage(b, 'done')
    await sync(p)
    for (const app of [p, b]) {
      await nav(app, 'home')
      await expect(sum(app)).toHaveText('40')
      await expect(act(app, 'edit:original')).toHaveCount(0)
    }
    expect(cloud.errors).toEqual([])
  } finally {
    await second.close()
  }
})
test(
  '上传后丢失响应，前台自动重试，失效后手动授权，重开不静默登录',
  { tag: '@drop-response' },
  async ({ page: p }) => {
    const cloud = new GoogleMock()
    cloud.failAfterWrite = true
    await start(p, cloud)
    await grant(p)
    await confirm(p, 'error')
    await expect(panel(p)).toContainText('网络')
    expect(cloud.files.size).toBe(1)
    await p.clock.fastForward(6500)
    await stage(p, 'done')
    expect(cloud.writes).toBe(1)
    await change(p, '前台自动同步')
    await nav(p, 'settings')
    await p.clock.fastForward(4500)
    await expect.poll(() => cloud.writes).toBe(2)
    await stage(p, 'done')
    cloud.status = 401
    await sync(p, 'error')
    await expect(panel(p)).toContainText('授权已过期')
    await change(p, '本地继续记录')
    cloud.status = 200
    await nav(p, 'settings')
    await link(p)
    await p.clock.fastForward(3_600_000)
    await expect(panel(p)).toContainText('授权已过期')
    const before = cloud.calls.length
    await p.reload()
    await expect(panel(p)).toContainText('需要重新授权')
    expect(cloud.calls).toHaveLength(before)
    await nav(p, 'home')
    await expect(act(p, 'edit:original')).toContainText('本地继续记录')
    expect(cloud.errors).toEqual([])
  },
)
test('收到损坏文件时不保存也不上传，授权窗口关闭可继续使用', async ({ page: p, browser }) => {
  const cloud = new GoogleMock()
  cloud.consent = false
  await start(p, cloud)
  await grant(p)
  await expect(panel(p)).toContainText('已取消')
  expect(cloud.files.size).toBe(0)
  cloud.consent = true
  await p.reload()
  await link(p)
  const b = await browser.newPage({ timezoneId: 'Asia/Shanghai' })
  try {
    cloud.badData = true
    await start(b, cloud, false)
    await grant(b)
    await confirm(b, 'error')
    await expect(panel(b)).toContainText('无法校验')
    expect(cloud.writes).toBe(1)
    await nav(b, 'home')
    await expect(sum(b)).toHaveText('0')
    cloud.badData = false
    await sync(b)
    await nav(b, 'home')
    await expect(sum(b)).toHaveText('20')
  } finally {
    await b.close()
  }
  expect(cloud.errors).toEqual([])
})
