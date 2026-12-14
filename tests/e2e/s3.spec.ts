import { test, expect, act, boot, deviceContents, file, nav, submit, sum } from './fixtures'
import { fixture, entry } from '../fixtures'
import { defaultTarget, openS3 } from '../../src/sync/s3'
import { payload, replicaName } from '../../src/sync/replica'
import { uid } from '../../src/domain/model'
import type { Page } from '@playwright/test'

const target = {
  ...defaultTarget,
  endpoint: 'https://objects.example.test',
  bucket: 'test-notes',
  pathStyle: false,
}
const keys = {
  accessKeyId: 'example-id',
  secretAccessKey: 'example-key',
  sessionToken: 'session+test/token=',
}
const panel = (p: Page) => p.locator('#nl-sync')
const stage = (p: Page, value: string) => expect(panel(p)).toHaveAttribute('data-stage', value)

async function begin(page: Page) {
  const { owner } = await openS3(target, keys)
  const docs = await Promise.all(
    ['first', 'second'].map(async (name) => {
      const id = uid()
      const text = await (await payload('s3', fixture([entry(name, { note: name })]), owner, id)).text()
      return { key: target.prefix + '/' + replicaName(id), text }
    }),
  )
  const requests: string[] = []
  const bodies: string[] = []
  const errors: string[] = []
  const state = { fault: '' }
  await page.exposeFunction(
    'localS3',
    (href: string, method: string, headers: Record<string, string>, body: string) => {
      const url = new URL(href)
      const key = url.pathname.slice(1)
      requests.push(
        method + ' ' + (key || (url.searchParams.get('max-keys') === '1' ? 'probe' : 'list')),
      )
      const reply = (data: string, status = 200) => ({ data, status })
      if (
        url.origin !== 'https://test-notes.objects.example.test' ||
        !headers.authorization?.startsWith('AWS4-HMAC-SHA256 Credential=' + keys.accessKeyId + '/') ||
        headers['x-amz-security-token'] !== keys.sessionToken ||
        href.includes(keys.accessKeyId) ||
        href.includes(keys.secretAccessKey) ||
        href.includes(keys.sessionToken)
      )
        errors.push('Unexpected request')
      if (state.fault === 'expired') return reply('<Error><Code>ExpiredToken</Code></Error>', 403)
      if (state.fault === 'signature')
        return reply('<Error><Code>SignatureDoesNotMatch</Code></Error>', 403)
      if (method === 'PUT') {
        if (headers['if-none-match'] !== '*' || !/^nianlun\/nianlun-v2-[a-f0-9]{32}\.json$/.test(key))
          errors.push('Unexpected write')
        bodies.push(body)
        return reply('')
      }
      if (key) {
        const doc = docs.find((f) => f.key === key)
        if (!doc) return reply('', 404)
        return reply(
          state.fault === 'corrupt' && doc === docs[1] ? doc.text.replace('second', 'broken') : doc.text,
        )
      }
      const query = url.searchParams
      if (query.get('prefix') !== 'nianlun/nianlun-v' || query.get('list-type') !== '2')
        errors.push('Unexpected list')
      const token = query.get('continuation-token')
      if (token && token !== 'p+/=&') errors.push('Unexpected token')
      const item = docs[token ? 1 : 0]
      const more = !token || state.fault === 'loop'
      const prefix = state.fault === 'prefix' ? 'other/' : 'nianlun/nianlun-v'
      const next =
        more && state.fault !== 'missing'
          ? '<NextContinuationToken>p+/=&amp;</NextContinuationToken>'
          : ''
      return reply(
        '<ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><Name>' +
          target.bucket +
          '</Name><Prefix>' +
          prefix +
          '</Prefix><KeyCount>' +
          (state.fault === 'count' ? 2 : 1) +
          '</KeyCount><IsTruncated>' +
          more +
          '</IsTruncated>' +
          next +
          '<Contents><Key>' +
          item.key +
          '</Key><Size>' +
          new Blob([item.text]).size +
          '</Size><ETag>&quot;test-etag&quot;</ETag></Contents></ListBucketResult>',
      )
    },
  )
  await page.addInitScript(() => {
    const service = (
      window as unknown as {
        localS3(
          url: string,
          method: string,
          headers: Record<string, string>,
          body: string,
        ): Promise<{ data: string; status: number }>
      }
    ).localS3
    const send = window.fetch.bind(window)
    window.fetch = async (input, init) => {
      const req = new Request(input, init)
      if (new URL(req.url).origin === location.origin) return send(input, init)
      const response = await service(
        req.url,
        req.method,
        Object.fromEntries(req.headers),
        await req.text(),
      )
      return new Response(response.data, { status: response.status })
    }
  })
  await boot(page)
  await nav(page, 'settings')
  await act(page, 'sync:s3').click()
  await page.locator('#s3-endpoint').fill(target.endpoint)
  await page.locator('#s3-bucket').fill(target.bucket)
  await page.locator('#s3-style').selectOption({ index: 1 })
  await credentials(page)
  return { state, requests, bodies, errors, docs }
}
async function credentials(p: Page) {
  await p.locator('#s3-access-key').fill(keys.accessKeyId)
  await p.locator('#s3-secret-key').fill(keys.secretAccessKey)
  await p.locator('#s3-session-token').fill(keys.sessionToken)
}

test('缺少安全加密环境时仍可本地使用，输入云服务凭据前已有明确提示', async ({ page: p }) => {
  await p.addInitScript(() => Object.defineProperty(crypto, 'subtle', { value: undefined }))
  await boot(p)
  await expect(sum(p)).toHaveText('0')
  await nav(p, 'settings')
  await act(p, 'sync:jump').click()
  await expect(panel(p).getByRole('alert')).toContainText('HTTPS')
  await expect(act(p, 'sync:s3')).toBeDisabled()
  await expect(p.locator('#s3-secret-key, #google-client-id')).toHaveCount(0)
  await expect(act(p, 'download')).toBeEnabled()
})

test('S3 逐项指出错误位置，CORS 仅包含当前来源、方法与请求头，不带出凭据', async ({ page: p }) => {
  await p.setViewportSize({ width: 320, height: 560 })
  const { requests } = await begin(p)
  const cases = [
    ['endpoint', 'http://example.test', target.endpoint],
    ['bucket', 'bucket/path', target.bucket],
    ['region', 'us/east', target.region],
    ['prefix', '../private', target.prefix],
  ]
  for (const [name, invalid, correct] of cases) {
    const field = p.locator('#s3-' + name)
    await field.fill(invalid)
    await act(p, 's3:connect').click()
    await expect(field).toBeFocused()
    await expect(field).toHaveAttribute('aria-invalid', 'true')
    await expect(panel(p).getByRole('alert')).toBeVisible()
    await field.fill(correct)
    await expect(panel(p).getByRole('alert')).toHaveCount(0)
  }
  await p.locator('#s3-bucket').fill('my.bucket')
  await act(p, 's3:connect').click()
  await expect(p.locator('#s3-style')).toBeFocused()
  await p.locator('#s3-style').selectOption({ index: 0 })
  await p.locator('.nl-s3-setup summary').click()
  const rules = JSON.parse(await p.locator('.nl-s3-setup pre').innerText())
  expect(rules).toEqual([
    {
      AllowedOrigins: [new URL(p.url()).origin],
      AllowedMethods: ['GET', 'PUT'],
      AllowedHeaders: ['Authorization', 'Content-Type', 'x-amz-*', 'If-Match', 'If-None-Match'],
      MaxAgeSeconds: 600,
    },
  ])
  expect(await panel(p).evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  expect(requests).toEqual([])
})

test('S3 仅在确认后合并分页结果，校验中途失败不写入，凭据不落盘，换桶和过期时保护本机', async ({
  page: p,
}) => {
  await p.setViewportSize({ width: 320, height: 640 })
  const { state, requests, bodies, errors, docs } = await begin(p)
  expect(requests).toEqual([])
  expect(await panel(p).evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  await act(p, 's3:connect').click()
  await stage(p, 'confirm')
  expect(requests).toEqual(['GET probe'])
  await act(p, 'drive:cancel').click()
  await expect(p.locator('#s3-secret-key')).toHaveValue('')
  await credentials(p)
  await act(p, 's3:connect').click()
  await stage(p, 'confirm')
  state.fault = 'corrupt'
  await act(p, 'drive:confirm').click()
  await stage(p, 'error')
  await expect(panel(p)).toContainText('无法校验')
  expect(requests.slice(2)).toEqual(['GET list', 'GET ' + docs[0].key, 'GET list', 'GET ' + docs[1].key])
  expect(bodies).toHaveLength(0)
  await nav(p, 'home')
  await expect(sum(p)).toHaveText('0')
  await nav(p, 'settings')
  state.fault = ''
  await act(p, 'drive:sync').click()
  await stage(p, 'done')
  expect(bodies).toHaveLength(1)
  const stored = (await deviceContents(p)) + (await file(p)) + bodies[0]
  for (const value of Object.values(keys)) expect(stored).not.toContain(value)
  await nav(p, 'home')
  await expect(sum(p)).toHaveText('40')
  await nav(p, 'settings')
  state.fault = 'expired'
  await act(p, 'drive:sync').click()
  await stage(p, 'error')
  await expect(panel(p)).toContainText('S3 凭据已过期')
  await expect(p.locator('#s3-secret-key')).toHaveValue('')
  await act(p, 'drive:disconnect').click()
  await submit(p)
  await expect(panel(p)).toContainText('未开启')
  await credentials(p)
  await p.locator('#s3-bucket').fill('other-bucket')
  const before = requests.length
  await act(p, 's3:connect').click()
  await stage(p, 'error')
  await expect(panel(p)).toContainText('绑定另一处 S3')
  expect(requests).toHaveLength(before)
  expect(errors).toEqual([])
})

test('S3 连接错误可重试，拒绝异常列表和循环分页，切换服务后不再访问 S3', async ({ page: p }) => {
  const { state, requests, errors, bodies } = await begin(p)
  state.fault = 'signature'
  await act(p, 's3:connect').click()
  await expect(panel(p)).toContainText('签名验证失败')
  for (const fault of ['prefix', 'missing', 'count']) {
    state.fault = fault
    const before = requests.length
    await act(p, 's3:connect').click()
    await expect.poll(() => requests.length).toBe(before + 1)
    await expect(panel(p)).toContainText('无法校验')
    await expect(act(p, 'drive:disconnect')).toHaveCount(0)
  }
  state.fault = 'loop'
  await act(p, 's3:connect').click()
  await stage(p, 'confirm')
  await act(p, 'drive:confirm').click()
  await stage(p, 'error')
  expect(requests.filter((r) => r === 'GET list')).toHaveLength(2)
  expect(bodies).toHaveLength(0)
  await act(p, 'drive:disconnect').click()
  await submit(p)
  await act(p, 'sync:drive').click()
  const before = requests.length
  await p.clock.fastForward(120000)
  expect(requests).toHaveLength(before)
  await expect(panel(p)).toHaveAttribute('data-provider', 'drive')
  expect(errors).toEqual([])
})
