import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import type { Page } from '@playwright/test'
import { signS3 } from '../../src/sync/sigv4'
import { test, expect, act, createPiano, dialog, file, nav, record, submit, sum } from '../e2e/fixtures'

// Only start a disposable local server. This test never reads AWS environment
// variables, a credential file, or a pre-existing user's bucket.
const image = 'minio/minio:RELEASE.2024-05-28T17-19-04Z'
const bucket = 'nianlun-test'
const prefix = '合奏 + 日记/琴谱 & (1)'
const keys = {
  accessKeyId: 'test' + randomBytes(8).toString('hex'),
  secretAccessKey: randomBytes(20).toString('hex'),
}
function docker(...args: string[]) {
  return execFileSync('docker', args, {
    encoding: 'utf8',
    env: {
      ...process.env,
      MINIO_ROOT_USER: keys.accessKeyId,
      MINIO_ROOT_PASSWORD: keys.secretAccessKey,
    },
  }).trim()
}
const panel = (page: Page) => page.locator('#nl-sync')
async function stage(page: Page, name: string) {
  await expect
    .poll(async () => {
      const state = await panel(page).getAttribute('data-stage')
      return state === 'error' ? await panel(page).locator('.nl-sync-msg').innerText() : state
    })
    .toBe(name)
}
async function setup(page: Page, endpoint: string) {
  await nav(page, 'settings')
  await act(page, 'sync:s3').click()
  await page.locator('#s3-endpoint').fill(endpoint)
  await page.locator('#s3-bucket').fill(bucket)
  await page.locator('#s3-prefix').fill(prefix)
  await page.locator('#s3-access-key').fill(keys.accessKeyId)
  await page.locator('#s3-secret-key').fill(keys.secretAccessKey)
  await act(page, 's3:connect').click()
  await stage(page, 'confirm')
  await expect(panel(page)).toContainText(bucket + '/' + prefix)
}
async function confirm(page: Page) {
  await act(page, 'sync:confirm').click()
  await stage(page, 'done')
}
async function sync(page: Page, result = 'done') {
  await nav(page, 'settings')
  await act(page, 'sync:now').click()
  await stage(page, result)
}

test('MinIO 上验证签名、中文目录、跨设备离线合并、冲突、重开和断开', async ({ page: a, browser }) => {
  const container = docker(
    'run',
    '--pull=never',
    '--rm',
    '--detach',
    '--tmpfs',
    '/data',
    '--publish',
    '127.0.0.1::9000',
    '-e',
    'MINIO_ROOT_USER',
    '-e',
    'MINIO_ROOT_PASSWORD',
    '-e',
    'MINIO_BROWSER=off',
    '-e',
    'MINIO_UPDATE=off',
    image,
    'server',
    '/data',
  )
  try {
    const addr = docker('port', container, '9000/tcp')
    expect(addr).toMatch(/^127\.0\.0\.1:\d+$/)
    const endpoint = 'http://' + addr
    await expect
      .poll(
        async () =>
          fetch(endpoint + '/minio/health/ready')
            .then((r) => r.status)
            .catch(() => 0),
        { timeout: 15000 },
      )
      .toBe(200)
    const url = new URL(endpoint + '/' + bucket)
    const body = new Blob([], { type: 'application/xml' })
    const headers = await signS3(url, 'us-east-1', keys, body)
    const create = await fetch(url, { method: 'PUT', headers, body })
    expect(create.status).toBe(200)
    const b = await browser.newPage({
      timezoneId: 'Asia/Shanghai',
      viewport: { width: 360, height: 730 },
      colorScheme: 'dark',
    })
    try {
      const requests: string[] = []
      for (const p of [a, b]) {
        p.on('request', (req) => {
          if (new URL(req.url()).origin === endpoint && req.method() !== 'OPTIONS')
            requests.push(req.method() + ' ' + new URL(req.url()).pathname)
        })
        await p.goto(process.env.NIANLUN_TEST_URL!)
        await expect(sum(p)).toHaveText('0')
      }
      await createPiano(a)
      await record(a, 20, '合奏')
      await setup(a, endpoint)
      expect(requests).toEqual(['GET /' + bucket + '/'])
      await confirm(a)
      const prior = requests.length
      await act(a, 'sync:test').click()
      await expect(panel(a)).toContainText('连接成功')
      expect(requests.slice(prior)).toEqual(['GET /' + bucket + '/'])
      await setup(b, endpoint)
      await confirm(b)
      for (const [page, min] of [
        [a, 10],
        [b, 30],
      ] as const) {
        await page.context().setOffline(true)
        await nav(page, 'home')
        await expect(sum(page)).toHaveText('20')
        await page.locator('.nl-cell.chosen').click()
        await record(page, min, '离线' + min)
      }
      for (const page of [a, b]) {
        await nav(page, 'settings')
        await page.context().setOffline(false)
        await expect(panel(page)).toContainText('已关联', { timeout: 10000 })
      }
      await sync(a)
      await sync(b)
      const writes = () => requests.filter((r) => r.startsWith('PUT '))
      const count = writes().length
      await sync(a)
      await sync(b)
      expect(writes()).toHaveLength(count)
      expect(new Set(writes()).size).toBe(2)
      for (const [page, change] of [
        [a, '甲的版本'],
        [b, '乙的版本'],
      ] as const) {
        await nav(page, 'home')
        await expect(sum(page)).toHaveText('60')
        await page.locator('.nl-entry').filter({ hasText: '合奏' }).click()
        await dialog(page).locator('[name=note]').fill(change)
        await submit(page)
      }
      await sync(a)
      await sync(b, 'review')
      await panel(b).locator('label').filter({ hasText: '乙的版本' }).click()
      await act(b, 'sync:resolve').click()
      await stage(b, 'done')
      await sync(a)
      await nav(a, 'home')
      await expect(a.locator('.nl-stream')).toContainText('乙的版本')
      const backup = await file(a)
      const settings = await a.evaluate(() => JSON.stringify([localStorage, sessionStorage]))
      for (const key of Object.values(keys)) {
        expect((backup + settings).includes(key)).toBe(false)
      }
      const beforeRestart = requests.length
      await a.reload()
      await stage(a, 'done')
      await expect(panel(a)).toContainText('凭据已加密保存在本机')
      expect(requests.slice(beforeRestart)).toContain('GET /' + bucket + '/')
      await expect(a.locator('#s3-secret-key')).toHaveCount(0)
      await nav(a, 'home')
      await a.locator('.nl-entry').filter({ hasText: '乙的版本' }).click()
      await a.getByLabel('删除这笔记录', { exact: true }).click()
      await submit(a)
      await sync(a)
      await sync(b)
      await nav(b, 'home')
      await expect(sum(b)).toHaveText('40')
      await act(a, 'sync:disconnect').click()
      await submit(a)
      await expect(panel(a)).toContainText('未开启')
      await expect(act(a, 'sync:webdav')).toBeEnabled()
      const paused = requests.length
      await a.reload()
      await expect(act(a, 'sync:restore')).toBeEnabled()
      expect(requests).toHaveLength(paused)
      await act(a, 'sync:restore').click()
      await stage(a, 'confirm')
      await confirm(a)
      await act(a, 'sync:delete').click()
      await submit(a)
      await expect(act(a, 'sync:restore')).toHaveCount(0)
      await expect(a.locator('#s3-secret-key')).toHaveValue('')
      await a.reload()
      await expect(a.locator('#s3-endpoint')).toHaveValue(endpoint)
      await expect(a.locator('#s3-prefix')).toHaveValue(prefix)
      await expect(a.locator('#s3-access-key')).toHaveValue('')
    } finally {
      await b.close()
    }
  } finally {
    docker('stop', '--time', '2', container)
  }
})
