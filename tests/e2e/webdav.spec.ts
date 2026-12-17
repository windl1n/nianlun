import type { Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import {
  act,
  boot,
  deviceContents,
  dialog,
  expect,
  file,
  nav,
  record,
  restoreJSON,
  submit,
  sum,
  test as base,
} from './fixtures'
import { TestDAV } from '../support/webdav.mjs'
import { entry, fixture } from '../support/journal'
import { exportFile } from '../../src/domain/backup'
import { exportCredentials } from '../../src/storage/credentialBackup'

const test = base.extend<{ cloud: TestDAV }>({
  cloud: async ({}, use) => {
    const server = new TestDAV()
    await server.start()
    try {
      await use(server)
      expect(server.errors).toEqual([])
    } finally {
      server.stop()
    }
  },
})
test.describe.configure({ timeout: 55000 })
const panel = (page: Page) => page.locator('#nl-sync')
const stage = (page: Page, state: string) => expect(panel(page)).toHaveAttribute('data-stage', state)
async function fill(page: Page, cloud: TestDAV) {
  await page.locator('#webdav-endpoint').fill(cloud.endpoint)
  await page.locator('#webdav-folder').fill(cloud.folder)
  await page.locator('#webdav-username').fill(cloud.username)
  await page.locator('#webdav-password').fill(cloud.password)
}
async function start(page: Page, cloud: TestDAV, withData = true) {
  await boot(page)
  if (withData) await restoreJSON(page, exportFile(fixture([entry('original', { note: '音阶' })])))
  await nav(page, 'settings')
  await act(page, 'sync:webdav').click()
  await fill(page, cloud)
}
async function link(page: Page, state = 'done') {
  await act(page, 'webdav:connect').click()
  await stage(page, 'confirm')
  await act(page, 'sync:confirm').click()
  await stage(page, state)
}
async function sync(page: Page, state = 'done') {
  await nav(page, 'settings')
  await act(page, 'sync:now').click()
  await stage(page, state)
}
async function change(page: Page, note: string) {
  await nav(page, 'home')
  await act(page, 'edit:original').click()
  await dialog(page).locator('[name=note]').fill(note)
  await submit(page)
  await expect(dialog(page)).toHaveCount(0)
}

test('WebDAV 先验证位置，确认前不建目录、不读写手记，断开后保留绑定和本机加密凭据', async ({
  page: p,
  cloud,
}) => {
  await p.setViewportSize({ width: 320, height: 600 })
  await start(p, cloud)
  await expect(panel(p).getByRole('group', { name: '同步服务' }).getByRole('button')).toHaveCount(2)
  await expect(p.locator('#webdav-persist')).toBeChecked()
  await p.locator('.nl-webdav-setup summary').click()
  await expect(panel(p)).toContainText(new URL(p.url()).origin)
  expect(await panel(p).evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  for (const [field, bad, good] of [
    ['endpoint', 'https://name:secret@other.test/dav/', cloud.endpoint],
    ['folder', '../private', cloud.folder],
    ['username', 'a:b', cloud.username],
  ]) {
    const input = p.locator('#webdav-' + field)
    await input.fill(bad)
    await act(p, 'webdav:connect').click()
    await expect(input).toBeFocused()
    await input.fill(good)
  }
  expect(cloud.calls).toEqual([])
  await act(p, 'webdav:connect').click()
  await stage(p, 'confirm')
  expect(cloud.calls).toEqual(['PROPFIND 0', 'PROPFIND 0 parent'])
  expect(cloud.exists).toBe(false)
  await expect(panel(p)).toContainText('创建专用目录')
  await expect(panel(p)).toContainText(cloud.folder)
  await expect(panel(p)).toContainText(cloud.username)
  await act(p, 'sync:cancel').click()
  expect(await deviceContents(p)).not.toContain('ciphertext')
  expect(cloud.exists).toBe(false)
  await expect(p.locator('#webdav-password')).toHaveValue('')
  await fill(p, cloud)
  await link(p)
  expect(cloud.calls.slice(-4)).toEqual(['MKCOL', 'PROPFIND 1', 'PUT', 'GET'])
  expect(cloud.files.size).toBe(1)
  const local = await deviceContents(p)
  expect(local).toContain('ciphertext')
  const exposed = local + (await file(p)) + [...cloud.files.values()][0].text
  for (const value of [cloud.password, cloud.username, cloud.endpoint, cloud.folder])
    expect(exposed).not.toContain(value)
  await p.reload()
  await stage(p, 'done')
  expect(cloud.writes).toBe(1)
  await act(p, 'sync:disconnect').click()
  await submit(p)
  await expect(act(p, 'sync:restore')).toBeVisible()
  const before = cloud.calls.length
  await act(p, 'sync:s3').click()
  await expect(act(p, 'sync:restore')).toHaveCount(0)
  await act(p, 'sync:webdav').click()
  await act(p, 'sync:edit').click()
  await fill(p, cloud)
  await p.locator('#webdav-username').fill('another')
  await act(p, 'webdav:connect').click()
  await expect(panel(p)).toContainText('已绑定另一处 WebDAV')
  expect(cloud.calls).toHaveLength(before)
  await act(p, 'sync:delete').click()
  await submit(p)
  await stage(p, 'idle')
  expect(await deviceContents(p)).not.toContain('ciphertext')
  await nav(p, 'home')
  await nav(p, 'settings')
  await act(p, 'demo').click()
  await nav(p, 'settings')
  await expect(panel(p)).toHaveCount(0)
  expect(cloud.calls).toHaveLength(before)
})

test('WebDAV 两端离线新增、幂等、并发编辑、删除冲突，选择后收敛', async ({
  page: p,
  cloud,
  browser,
}) => {
  const second = await browser.newContext({
    timezoneId: 'Asia/Shanghai',
    viewport: { width: 360, height: 740 },
    colorScheme: 'dark',
  })
  try {
    const b = await second.newPage()
    await start(p, cloud)
    await act(p, 'sync:manual').click()
    await link(p)
    cloud.fault = 'absolute'
    await start(b, cloud, false)
    await act(b, 'sync:manual').click()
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
      await expect(panel(app)).toContainText('有本地修改待同步')
    }
    await sync(p)
    await sync(b)
    await sync(p)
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
    await expect(act(b, 'sync:resolve')).toBeDisabled()
    await panel(b).locator('label').filter({ hasText: '端乙' }).click()
    if (process.env.NIANLUN_REVIEW) {
      await b.locator('.nl-cloud-review').evaluate((el) => el.scrollIntoView({ block: 'center' }))
      await b.screenshot({ path: 'artifacts/review/conflict.png' })
    }
    await act(b, 'sync:resolve').click()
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
    await act(b, 'sync:resolve').click()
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

test('WebDAV 容错，拒绝畸形列表、损坏内容和覆盖冲突，不跟随外部地址', async ({ page: p, cloud }) => {
  await start(p, cloud)
  await act(p, 'sync:manual').click()
  await link(p)
  await change(p, '本机独立修改')
  for (const fault of [
    'missing-root',
    'foreign',
    'traversal',
    'duplicate',
    'future',
    'oversize',
    'doctype',
    'incomplete',
  ]) {
    cloud.fault = fault
    const count = cloud.calls.length
    await sync(p, 'error')
    await expect(panel(p)).toContainText('无法校验')
    expect(cloud.calls.slice(count)).toEqual(['PROPFIND 1'])
  }
  cloud.fault = 'corrupt'
  await sync(p, 'error')
  await expect(panel(p)).toContainText('无法校验')
  cloud.fault = 'precondition'
  await sync(p, 'error')
  await expect(panel(p)).toContainText('云端文件已变化')
  expect(cloud.writes).toBe(1)
  cloud.fault = 'fake-success'
  await sync(p, 'error')
  await expect(panel(p)).toContainText('无法校验')
  expect(cloud.writes).toBe(1)
  cloud.fault = 'weak'
  // Change the bytes between the initial download and the pre-write check.
  const remote = [...cloud.files.values()][0]
  const original = remote.text
  let reads = 0
  cloud.server.prependListener('request', (req) => {
    if (req.method === 'GET' && ++reads === 2) remote.text += ' '
  })
  await sync(p, 'error')
  await expect(panel(p)).toContainText('云端文件已变化')
  expect(reads).toBe(2)
  expect(cloud.writes).toBe(1)
  remote.text = original
  await sync(p)
  expect(cloud.writes).toBe(2)
  expect([...cloud.files.values()][0].text).toContain('本机独立修改')
  cloud.fault = 'replay'
  await change(p, '重复的条件上传')
  await sync(p)
  expect(cloud.writes).toBe(3)
  cloud.status = 401
  await sync(p, 'error')
  await expect(panel(p)).toContainText('身份验证失败')
  await nav(p, 'home')
  await expect(sum(p)).toHaveText('20')
})

test(
  'WebDAV 上传响应丢失后自动重试，手动模式不重试，重开不主动联网',
  { tag: '@drop-response' },
  async ({ page: p, cloud }) => {
    cloud.fault = 'drop'
    await start(p, cloud)
    await link(p, 'error')
    await expect(panel(p)).toContainText('网络')
    expect(cloud.files.size).toBe(1)
    await p.clock.fastForward(6500)
    await stage(p, 'done')
    expect(cloud.writes).toBe(1)
    await change(p, '暂不上传')
    await nav(p, 'settings')
    await act(p, 'sync:manual').click()
    const before = cloud.calls.length
    await p.clock.fastForward(120000)
    expect(cloud.calls).toHaveLength(before)
    cloud.status = 503
    await sync(p, 'error')
    const failed = cloud.calls.length
    await p.clock.fastForward(120000)
    await p.reload()
    await expect(act(p, 'sync:manual')).toHaveAttribute('aria-pressed', 'true')
    expect(cloud.calls).toHaveLength(failed)
    cloud.status = 0
    await act(p, 'status').click()
    await act(p, 'status:sync').click()
    await stage(p, 'done')
    await p.keyboard.press('Escape')
    await change(p, '切回自动后上传')
    await nav(p, 'settings')
    await act(p, 'sync:auto').click()
    await p.clock.fastForward(5000)
    await expect.poll(() => cloud.writes).toBe(3)
    await stage(p, 'done')
  },
)

test('WebDAV 仅本次使用的凭据不可导出，重开不连接', async ({ page: p, cloud }) => {
  await start(p, cloud)
  await p.locator('#webdav-persist').uncheck()
  await link(p)
  await expect(act(p, 'credentials:export')).toHaveCount(0)
  const count = cloud.calls.length
  await p.reload()
  await expect(panel(p)).toContainText('需要重新连接')
  expect(cloud.calls).toHaveLength(count)
  expect(await deviceContents(p)).not.toContain('ciphertext')
})

test('本机导出加密的 WebDAV 凭据，新设备可离线核对和导入，另行确认才开始同步', async ({
  page: p,
  cloud,
  browser,
}) => {
  const passphrase = '单独保管的凭据文件 / passphrase'
  await start(p, cloud)
  await act(p, 'sync:manual').click()
  await link(p)
  await act(p, 'credentials:export').click()
  await p.locator('#credentials-passphrase').fill(passphrase)
  await p.locator('#credentials-repeat').fill('different')
  await submit(p)
  await expect(dialog(p)).toContainText('两次输入的口令不同')
  await p.locator('#credentials-repeat').fill(passphrase)
  const [download] = await Promise.all([p.waitForEvent('download'), submit(p)])
  const data = await readFile(await download.path())
  expect(download.suggestedFilename()).toMatch(/^年轮凭据-WebDAV-.*\.json$/)
  expect(JSON.parse(data.toString()).application).toBe('nianlun-credentials')
  const journal = await file(p)
  for (const secret of [passphrase, cloud.password, cloud.endpoint, cloud.username, cloud.folder])
    expect(data.toString() + journal + (await deviceContents(p))).not.toContain(secret)
  expect(data.toString()).not.toContain('音阶')
  expect(journal).not.toContain('ciphertext')
  const count = cloud.calls.length
  await act(p, 'sync:disconnect').click()
  await submit(p)
  const unchanged = await deviceContents(p)
  const foreign = await exportCredentials(
    {
      provider: 'webdav',
      target: { endpoint: cloud.endpoint, folder: '另一份手记' },
      credentials: { username: cloud.username, password: cloud.password },
    },
    passphrase,
  )
  await p.locator('#credentials-upload').setInputFiles({
    name: 'foreign.json',
    mimeType: 'application/json',
    buffer: Buffer.from(foreign),
  })
  await p.locator('#credentials-passphrase').fill(passphrase)
  await submit(p)
  await expect(dialog(p)).toContainText('已绑定另一处 WebDAV')
  await act(p, 'close').click()
  expect(await deviceContents(p)).toEqual(unchanged)
  expect(cloud.calls).toHaveLength(count)
  const b = await browser.newPage({ timezoneId: 'Asia/Shanghai', viewport: { width: 320, height: 600 } })
  try {
    await boot(b)
    await nav(b, 'settings')
    await b.context().setOffline(true)
    const select = () =>
      b
        .locator('#credentials-upload')
        .setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: data })
    await select()
    await b.locator('#credentials-passphrase').fill('wrong password')
    await submit(b)
    await expect(dialog(b)).toContainText('无法解密')
    await b.locator('#credentials-passphrase').fill(passphrase)
    await submit(b)
    await expect(dialog(b)).toContainText(cloud.username)
    await expect(dialog(b)).not.toContainText(cloud.password)
    await act(b, 'close').click()
    expect(await deviceContents(b)).not.toContain('ciphertext')
    await select()
    await b.locator('#credentials-passphrase').fill(passphrase)
    await submit(b)
    await expect(dialog(b)).toContainText('确认保存')
    await submit(b)
    await expect(dialog(b)).toHaveCount(0)
    await expect(act(b, 'sync:restore')).toBeVisible()
    const local = await deviceContents(b)
    expect(local).toContain('ciphertext')
    for (const secret of [passphrase, cloud.password, cloud.endpoint, cloud.username, cloud.folder])
      expect(local).not.toContain(secret)
    await b.context().setOffline(false)
    await b.reload()
    await expect(act(b, 'sync:restore')).toBeEnabled()
    expect(cloud.calls).toHaveLength(count)
    await nav(b, 'home')
    await expect(sum(b)).toHaveText('0')
    await nav(b, 'settings')
    await act(b, 'sync:restore').click()
    await stage(b, 'confirm')
    expect(cloud.calls.slice(count)).toEqual(['PROPFIND 0'])
    await act(b, 'sync:confirm').click()
    await stage(b, 'done')
    await nav(b, 'home')
    await expect(sum(b)).toHaveText('20')
    expect(cloud.files.size).toBe(2)
  } finally {
    await b.close()
  }
})

test('联网首次导入默认测试，确认启用前不创建目录', async ({ page, cloud }) => {
  await boot(page)
  await nav(page, 'settings')
  const passphrase = 'use a separate backup passphrase'
  const data = await exportCredentials(
    {
      provider: 'webdav',
      target: { endpoint: cloud.endpoint, folder: cloud.folder },
      credentials: { username: cloud.username, password: cloud.password },
    },
    passphrase,
  )
  await page.locator('#credentials-upload').setInputFiles({
    name: 'first.json',
    mimeType: 'application/json',
    buffer: Buffer.from(data),
  })
  await page.locator('#credentials-passphrase').fill(passphrase)
  await submit(page)
  await expect(page.locator('#credentials-enable')).toBeChecked()
  await expect(dialog(page)).toContainText('保存并测试')
  expect(cloud.calls).toEqual([])
  await submit(page)
  await stage(page, 'confirm')
  expect(cloud.calls).toEqual(['PROPFIND 0', 'PROPFIND 0 parent'])
  expect(cloud.exists).toBe(false)
  await act(page, 'sync:confirm').click()
  await stage(page, 'done')
  await expect(panel(page)).toHaveAttribute('data-active', 'webdav')
  expect(cloud.exists).toBe(true)
})
