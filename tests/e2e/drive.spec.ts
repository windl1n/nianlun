import {
  test,
  expect,
  nav,
  act,
  dialog,
  submit,
  restoreJSON,
  record,
  file,
  sum,
  demo,
  deviceContents,
} from './fixtures'
import { GoogleMock } from './mockGoogle'
import { entry, fixture } from '../fixtures'
import { exportFile } from '../../src/domain/backup'
import { nianlunWebClientId } from '../../src/sync/googleId'
import { listenLocal, staticSite } from './serve.mjs'
import { execFile } from 'node:child_process'
import { createServer } from 'node:http'
import { promisify } from 'node:util'
import type { Page } from '@playwright/test'

test.describe.configure({ mode: 'default', timeout: 55000 })
let url: string, defaultUrl: string
const sites: ReturnType<typeof staticSite>[] = []

async function buildSite(root: string, id: string) {
  // Each worker owns its output directory. No test writes to shared dist/.
  await promisify(execFile)(
    process.execPath,
    ['node_modules/vite/bin/vite.js', 'build', '--bypass-lock', '--outDir', root],
    {
      env: {
        ...process.env,
        VITE_GOOGLE_CLIENT_ID: id,
        NIANLUN_BASE: '/nianlun/',
      },
    },
  )
  const site = staticSite(root, '/nianlun/', true)
  sites.push(site)
  return (await listenLocal(site)) + '/nianlun/'
}
test.beforeAll(async ({}, info) => {
  url = await buildSite(info.outputPath('oauth-web'), '7777-integration.apps.googleusercontent.com')
  defaultUrl = await buildSite(info.outputPath('default-web'), '')
})
test.afterAll(() => {
  for (const site of sites) {
    site.closeAllConnections()
    site.close()
  }
})
const panel = (p: Page) => p.locator('.nl-drive')
const stage = (p: Page, s: string) => expect(panel(p)).toHaveAttribute('data-stage', s)
const driveAction = (p: Page, key: string) => act(p, 'drive:' + key).click()
async function start(p: Page, cloud: GoogleMock, fill = true, target = url, s3Origin?: string) {
  await cloud.intercept(p, s3Origin)
  await p.clock.install({ time: new Date('2026-12-13T15:00:00+08:00') })
  const response = await p.goto(target)
  expect(response?.headers()['content-security-policy']).toContain(
    "connect-src 'self' http://127.0.0.1:*",
  )
  await expect(sum(p)).toHaveText('0')
  if (fill) await restoreJSON(p, exportFile(fixture([entry('original', { note: '音阶' })])))
  await nav(p, 'settings')
}
async function grant(p: Page) {
  await driveAction(p, 'authorize')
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
  await expect(p.locator('html')).toHaveAttribute('data-oauth-prompt', 'select_account')
  expect(cloud.calls).toEqual(['sdk', 'GET /drive/v3/about'])
  await driveAction(p, 'cancel')
  expect(cloud.files.size).toBe(0)
  await link(p)
  expect(cloud.files.size).toBe(1)
  const text = await file(p)
  expect(text).not.toContain(cloud.token)
  expect(text).not.toContain('tester@example.test')
  const stored = await deviceContents(p)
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
    await expect(panel(p)).toContainText('有本地修改待同步')
    await expect(panel(p)).not.toContainText('两端已知的修改都已合并')
    await p.clock.fastForward(4500)
    await expect.poll(() => cloud.writes).toBe(2)
    await stage(p, 'done')
    cloud.status = 401
    await sync(p, 'error')
    await expect(panel(p)).toContainText('授权已过期')
    await change(p, '本地继续记录')
    await expect(act(p, 'page:settings')).toHaveAttribute('aria-description', /有修改尚未同步/)
    cloud.status = 200
    await nav(p, 'settings')
    await grant(p)
    await stage(p, 'done')
    await expect(p.locator('html')).toHaveAttribute('data-oauth-prompt', '')
    await expect(act(p, 'page:settings')).not.toHaveAttribute('aria-description')
    await p.clock.fastForward(3_350_000)
    await expect(act(p, 'drive:sync')).toBeVisible()
    await p.clock.fastForward(250_000)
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
test('Drive 仅手动同步会取消已排队的修改，失败不自动重试，切回自动再上传', async ({ page: p }) => {
  const cloud = new GoogleMock()
  await start(p, cloud)
  await link(p)
  await change(p, '暂不上传')
  await nav(p, 'settings')
  await act(p, 'sync:manual').click()
  await expect(act(p, 'sync:manual')).toHaveAttribute('aria-pressed', 'true')
  const before = cloud.calls.length
  await p.clock.fastForward(120000)
  await expect(panel(p)).toContainText('有本地修改待同步')
  expect(cloud.calls).toHaveLength(before)
  cloud.failAfterWrite = true
  await sync(p, 'error')
  const failed = cloud.calls.length
  await p.clock.fastForward(120000)
  expect(cloud.calls).toHaveLength(failed)
  await sync(p)
  await change(p, '保存到本机')
  await nav(p, 'settings')
  const last = cloud.calls.length
  await p.reload()
  await expect(act(p, 'sync:manual')).toHaveAttribute('aria-pressed', 'true')
  expect(cloud.calls).toHaveLength(last)
  await act(p, 'status').click()
  await expect(act(p, 'status:sync')).toHaveText('授权并同步')
  expect(cloud.calls).toHaveLength(last)
  await act(p, 'status:sync').click()
  await stage(p, 'done')
  await expect(act(p, 'status')).toHaveText('已保持最新')
  await p.keyboard.press('Escape')
  await change(p, '切回自动后上传')
  await nav(p, 'settings')
  const writes = cloud.writes
  await act(p, 'sync:auto').click()
  await expect(act(p, 'sync:auto')).toHaveAttribute('aria-pressed', 'true')
  await p.clock.fastForward(4500)
  await expect.poll(() => cloud.writes).toBe(writes + 1)
  await stage(p, 'done')
  expect(cloud.errors).toEqual([])
})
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

test('网页内置客户端，首次点击直接授权，弹窗被拦截后可重试', async ({ page: p }) => {
  const cloud = new GoogleMock()
  await start(p, cloud, false, defaultUrl)
  await expect(act(p, 'drive:authorize')).toHaveText('连接 Google Drive')
  await expect(p.locator('#google-client-id')).toHaveCount(0)
  expect(cloud.calls).toEqual([])
  await grant(p)
  await stage(p, 'confirm')
  expect(cloud.calls).toEqual(['sdk', 'GET /drive/v3/about'])
  expect(cloud.files.size).toBe(0)
  await driveAction(p, 'cancel')
  cloud.blockPopup = true
  await p.reload()
  await grant(p)
  await stage(p, 'error')
  await expect(panel(p)).toContainText('弹出窗口')
  await grant(p)
  await stage(p, 'confirm')
  expect(cloud.calls).toEqual(['sdk', 'GET /drive/v3/about', 'sdk', 'GET /drive/v3/about'])
  expect(cloud.errors).toEqual([])
})

test('自定义客户端可修复来源错误和组件加载失败，重开仍可授权并可恢复默认值', async ({ page: p }) => {
  const cloud = new GoogleMock()
  await p.setViewportSize({ width: 320, height: 650 })
  await start(p, cloud, true, defaultUrl)
  await act(p, 'sync:jump').click()
  await expect(p).toHaveURL(/#\/settings\/sync$/)
  await p.reload()
  await expect(panel(p)).toBeFocused()
  await expect(act(p, 'drive:authorize')).toBeInViewport()
  expect(cloud.calls).toHaveLength(0)
  await driveAction(p, 'setup')
  const input = p.locator('#google-client-id')
  await expect(input).toHaveValue(nianlunWebClientId)
  await expect(panel(p)).toContainText(new URL(defaultUrl).origin)
  await expect(panel(p).getByText('启用 Drive API')).toHaveAttribute('href', /drive\.googleapis\.com$/)
  await expect(panel(p).getByText('创建 Web 应用客户端')).toHaveAttribute('href', /auth\/clients$/)
  await input.fill('   ')
  await driveAction(p, 'save-id')
  await expect(input).toHaveAttribute('aria-invalid', 'true')
  await input.fill('not-a-public-client')
  await driveAction(p, 'save-id')
  await expect(panel(p).getByRole('alert')).toContainText('不要输入客户端密钥')
  expect(await p.evaluate(() => JSON.stringify(localStorage))).not.toContain('not-a-public-client')
  await input.fill('7777-other.apps.googleusercontent.com')
  await driveAction(p, 'save-id')
  expect(cloud.calls).toEqual([])
  cloud.brokenScript = true
  await driveAction(p, 'authorize')
  await stage(p, 'error')
  await expect(panel(p)).toContainText('accounts.google.com')
  cloud.brokenScript = false
  await grant(p)
  await stage(p, 'error')
  await expect(panel(p)).toContainText('JavaScript 来源 ' + new URL(defaultUrl).origin)
  expect(cloud.calls).toEqual(['sdk', 'sdk'])
  await driveAction(p, 'setup')
  await input.fill(' 7777-local.apps.googleusercontent.com ')
  await driveAction(p, 'save-id')
  await grant(p)
  await stage(p, 'confirm')
  const [backup] = await Promise.all([p.waitForEvent('download'), act(p, 'sync:backup').click()])
  expect(backup.suggestedFilename()).toMatch(/^年轮备份-.*\.json$/)
  await stage(p, 'confirm')
  expect(cloud.files.size).toBe(0)
  await confirm(p)
  expect(cloud.files.size).toBe(1)
  expect(await file(p)).not.toContain('7777-local')
  const calls = cloud.calls.length
  await p.reload()
  await expect(panel(p)).toContainText('需要重新授权')
  await expect(act(p, 'page:settings')).toHaveAttribute('aria-description', /重新连接 Google Drive/)
  expect(cloud.calls).toHaveLength(calls)
  cloud.account = 'wrong-after-restart'
  await grant(p)
  await stage(p, 'error')
  await expect(panel(p)).toContainText('另一个 Google 账号')
  await expect(p.locator('html')).toHaveAttribute('data-oauth-prompt', '')
  expect(cloud.calls.slice(calls)).toEqual(['sdk', 'GET /drive/v3/about'])
  cloud.account = 'testAccount1'
  await driveAction(p, 'choose')
  await stage(p, 'done')
  await expect(p.locator('html')).toHaveAttribute('data-oauth-prompt', 'select_account')
  expect(cloud.writes).toBe(1)
  await unlink(p)
  await driveAction(p, 'setup')
  await expect(input).toHaveValue('7777-local.apps.googleusercontent.com')
  await p.getByRole('button', { name: '恢复默认' }).click()
  await p.reload()
  await driveAction(p, 'setup')
  await expect(input).toHaveValue(nianlunWebClientId)
  expect(cloud.errors).toEqual([])
})

test('切换同步服务需确认，页面提供的跨域规则允许 S3 条件写入，旧服务保持断开', async ({ page: p }) => {
  const drive = new GoogleMock()
  const problems: string[] = []
  let rule: { AllowedOrigins: string[]; AllowedHeaders: string[]; AllowedMethods: string[] }
  let key = '',
    text = '',
    requests = 0,
    version = 0
  const s3 = createServer(async (req, res) => {
    requests++
    if (!rule || req.headers.origin !== rule.AllowedOrigins[0]) {
      problems.push('unexpected origin')
      return res.writeHead(403).end()
    }
    res.setHeader('Access-Control-Allow-Origin', rule.AllowedOrigins[0])
    if (req.method === 'OPTIONS') {
      const requested = String(req.headers['access-control-request-headers']).split(/,\s*/)
      const allowed = rule.AllowedHeaders.map((h) => h.toLowerCase())
      for (const header of requested)
        if (!allowed.includes(header) && !(allowed.includes('x-amz-*') && header.startsWith('x-amz-')))
          problems.push('missing CORS header ' + header)
      res.setHeader('Access-Control-Allow-Headers', requested.join(','))
      res.setHeader('Access-Control-Allow-Methods', rule.AllowedMethods.join(','))
      return res.writeHead(204).end()
    }
    if (
      !req.headers.authorization?.startsWith('AWS4-HMAC-SHA256 Credential=s3-test-id/') ||
      req.headers['x-amz-security-token'] !== 's3-test-session'
    )
      problems.push('unexpected credentials')
    if (req.method === 'GET' && req.url?.startsWith('/notes/?')) {
      const item = key
        ? '<Contents><Key>' +
          key +
          '</Key><ETag>"rev-' +
          version +
          '"</ETag><Size>' +
          Buffer.byteLength(text) +
          '</Size></Contents>'
        : ''
      return res.end(
        '<ListBucketResult><Name>notes</Name><Prefix>nianlun/nianlun-v</Prefix><IsTruncated>false</IsTruncated>' +
          item +
          '</ListBucketResult>',
      )
    }
    if (req.method === 'GET' && req.url === '/notes/' + key) return res.end(text)
    if (req.method !== 'PUT' || !/^\/notes\/nianlun\/nianlun-v2-[a-f0-9]{32}\.json$/.test(req.url!)) {
      problems.push('unexpected request')
      return res.writeHead(400).end()
    }
    if (key ? req.headers['if-match'] !== '"rev-' + version + '"' : req.headers['if-none-match'] !== '*')
      problems.push('missing condition')
    key = req.url!.slice('/notes/'.length)
    const chunks = []
    for await (const part of req) chunks.push(part)
    text = Buffer.concat(chunks).toString('utf8')
    version++
    res.end()
  })
  const endpoint = await listenLocal(s3)
  try {
    await start(p, drive, true, url, endpoint)
    await link(p)
    await unlink(p)
    const calls = drive.calls.length
    await act(p, 'sync:s3').click()
    rule = JSON.parse((await p.locator('.nl-s3-setup pre').textContent())!)[0]
    await p.locator('#s3-endpoint').fill(endpoint)
    await p.locator('#s3-bucket').fill('notes')
    await p.locator('#s3-access-key').fill('s3-test-id')
    await p.locator('#s3-secret-key').fill('s3-test-secret')
    await p.locator('#s3-session-token').fill('s3-test-session')
    await p.getByLabel('在本机记住存储位置').uncheck()
    await act(p, 's3:connect').click()
    await stage(p, 'confirm')
    await expect(panel(p)).toContainText('之前合并的记录也会同步到新位置')
    expect(version).toBe(0)
    await driveAction(p, 'confirm')
    await stage(p, 'done')
    expect(text).toContain('音阶')
    expect(JSON.parse(text)).toHaveProperty('s3')
    expect(text).not.toContain(drive.token)
    expect(text).not.toContain('s3-test-')
    await change(p, '从私有桶合并')
    await sync(p)
    expect(version).toBe(2)
    expect(text).toContain('从私有桶合并')
    expect(drive.calls).toHaveLength(calls)
    await unlink(p)
    const count = requests
    await expect(p.locator('#s3-endpoint')).toHaveValue('')
    await act(p, 'sync:drive').click()
    await grant(p)
    await stage(p, 'confirm')
    await expect(panel(p)).toContainText('之前合并的记录也会同步到新位置')
    await confirm(p)
    const driveText = Array.from(drive.files.values())[0].data
    expect(driveText).toContain('从私有桶合并')
    expect(driveText).not.toContain('s3-test-')
    expect(JSON.parse(driveText)).not.toHaveProperty('s3')
    expect(requests).toBe(count)
    expect(drive.errors).toEqual([])
    expect(problems).toEqual([])
  } finally {
    s3.closeAllConnections()
    s3.close()
  }
})
