import { test, expect, act, boot, deviceContents, file, nav, submit, sum } from './fixtures'
import { exportCredentials } from '../../src/storage/credentialBackup'
import { TestDAV } from '../support/webdav.mjs'
import { fixture, entry } from '../support/journal'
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
  await page
    .context()
    .exposeFunction(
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
            state.fault === 'corrupt' && doc === docs[1]
              ? doc.text.replace('second', 'broken')
              : doc.text,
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
  await page.context().addInitScript(() => {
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
      const url = new URL(req.url)
      if (url.origin === location.origin || url.hostname === '127.0.0.1') return send(input, init)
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
  await expect(p.locator('#s3-secret-key, #webdav-password')).toHaveCount(0)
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

test('七牛云提示 S3 空间名和签名区域，跨域设置可逐项复制且不带凭据', async ({ page: p }) => {
  await p.setViewportSize({ width: 320, height: 560 })
  const { requests } = await begin(p)
  await p.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: (text: string) => document.body.setAttribute('data-copied', text) },
    })
  })
  const endpoint = p.locator('#s3-endpoint')
  const form = p.locator('.nl-s3-setup')
  await endpoint.fill('https://notes.s3.cn-south-1.qiniucs.com/')
  await expect(form).toContainText('S3 空间名')
  await expect(form).toContainText('https://s3.cn-south-1.qiniucs.com')
  await expect(form).toContainText('对应的区域为 cn-south-1')
  await endpoint.fill('https://s3.cn-south-1.qiniucs.com')
  await p.locator('#s3-region').fill('cn-south-1')
  await expect(form).not.toContainText('对应的区域')
  await form.locator('summary').click()
  await form.getByRole('button', { name: '复制来源' }).click()
  await expect(p.locator('body')).toHaveAttribute('data-copied', new URL(p.url()).origin)
  const headers =
    'Authorization\nContent-Type\nx-amz-content-sha256\nx-amz-date\nx-amz-security-token\nIf-Match\nIf-None-Match'
  expect(await form.locator('pre').textContent()).toBe(headers)
  await form.getByRole('button', { name: '复制允许的请求头' }).click()
  await expect(p.locator('body')).toHaveAttribute('data-copied', headers)
  expect(await panel(p).evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  await endpoint.fill('https://s3.cn-south-1.qiniucs.com.example.test')
  await expect(form.getByRole('button', { name: '复制 CORS 规则' })).toBeVisible()
  expect(requests).toEqual([])
})

test('S3 仅在确认后合并分页结果，校验中途失败不写入，凭据无明文，换桶和过期时保护本机', async ({
  page: p,
}) => {
  await p.setViewportSize({ width: 320, height: 640 })
  const { state, requests, bodies, errors, docs } = await begin(p)
  expect(requests).toEqual([])
  expect(await panel(p).evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  await act(p, 's3:connect').click()
  await stage(p, 'confirm')
  expect(requests).toEqual(['GET probe'])
  await act(p, 'sync:cancel').click()
  await expect(p.locator('#s3-secret-key')).toHaveValue('')
  await credentials(p)
  await act(p, 's3:connect').click()
  await stage(p, 'confirm')
  state.fault = 'corrupt'
  await act(p, 'sync:confirm').click()
  await stage(p, 'error')
  await expect(panel(p)).toContainText('无法校验')
  expect(requests.slice(2)).toEqual(['GET list', 'GET ' + docs[0].key, 'GET list', 'GET ' + docs[1].key])
  expect(bodies).toHaveLength(0)
  await nav(p, 'home')
  await expect(sum(p)).toHaveText('0')
  await nav(p, 'settings')
  state.fault = ''
  await act(p, 'sync:now').click()
  await stage(p, 'done')
  expect(bodies).toHaveLength(1)
  const stored = (await deviceContents(p)) + (await file(p)) + bodies[0]
  for (const value of Object.values(keys)) expect(stored).not.toContain(value)
  await nav(p, 'home')
  await expect(sum(p)).toHaveText('40')
  await nav(p, 'settings')
  state.fault = 'expired'
  await act(p, 'sync:now').click()
  await stage(p, 'error')
  await expect(panel(p)).toContainText('S3 凭据已过期')
  await act(p, 'sync:test').click()
  await expect.poll(() => requests.at(-1)).toBe('GET probe')
  await expect(panel(p)).toContainText('S3 凭据已过期')
  await act(p, 'sync:edit').click()
  await expect(p.locator('#s3-secret-key')).toHaveValue('')
  await act(p, 'sync:edit').click()
  await act(p, 'sync:disconnect').click()
  await submit(p)
  await expect(panel(p)).toContainText('未开启')
  await act(p, 'sync:edit').click()
  await credentials(p)
  await p.locator('#s3-bucket').fill('other-bucket')
  const before = requests.length
  await act(p, 's3:connect').click()
  await stage(p, 'error')
  await expect(panel(p)).toContainText('绑定另一处 S3')
  expect(requests).toHaveLength(before)
  expect(errors).toEqual([])
})

test('S3 只在确认后加密保存，自动连接使用加密位置，断开保留，删除后重开不再连接', async ({
  page: p,
}) => {
  await p.setViewportSize({ width: 320, height: 600 })
  const { requests, errors } = await begin(p)
  await expect(p.locator('#s3-persist')).toBeChecked()
  await act(p, 's3:connect').click()
  await stage(p, 'confirm')
  expect(await deviceContents(p)).not.toContain('ciphertext')
  await act(p, 'sync:confirm').click()
  await stage(p, 'done')
  const contents = await deviceContents(p)
  expect(contents).toContain('ciphertext')
  for (const value of Object.values(keys)) expect(contents).not.toContain(value)
  // Editable location preferences must never redirect a signed request.
  await p.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => k.endsWith(':s3-location'))!
    const original = JSON.parse(localStorage.getItem(key)!)
    localStorage.setItem(key, JSON.stringify({ ...original, endpoint: 'https://other.example.test' }))
  })
  const before = requests.length
  await p.reload()
  await stage(p, 'done')
  expect(requests[before]).toBe('GET list')
  expect(errors).toEqual([])
  await expect(panel(p)).toContainText(target.endpoint)
  await expect(act(p, 'sync:delete')).toBeEnabled()
  expect(await panel(p).evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  await act(p, 'sync:disconnect').click()
  await submit(p)
  await expect(act(p, 'sync:restore')).toBeEnabled()
  const inactive = requests.length
  await p.reload()
  await expect(act(p, 'sync:restore')).toBeEnabled()
  await p.clock.fastForward(120000)
  expect(requests).toHaveLength(inactive)
  await act(p, 'sync:restore').click()
  await stage(p, 'confirm')
  expect(requests.slice(inactive)).toEqual(['GET probe'])
  await act(p, 'sync:confirm').click()
  await stage(p, 'done')
  await act(p, 'sync:delete').click()
  await submit(p)
  await expect(act(p, 's3:connect')).toBeVisible()
  expect(await deviceContents(p)).not.toContain('ciphertext')
  const removed = requests.length
  await p.reload()
  await expect(p.locator('#s3-secret-key')).toHaveValue('')
  await expect(act(p, 'sync:restore')).toHaveCount(0)
  expect(requests).toHaveLength(removed)
  expect(errors).toEqual([])
})

test('右上角显示待同步、同步中和已保持最新，查看状态不触发手动同步', async ({ page: p }) => {
  const { requests } = await begin(p)
  await act(p, 'sync:manual').click()
  await act(p, 's3:connect').click()
  await stage(p, 'confirm')
  const badge = act(p, 'status')
  await expect(badge).toHaveText('待确认')
  await act(p, 'sync:confirm').click()
  await stage(p, 'done')
  await expect(badge).toHaveText('已保持最新')
  const before = requests.length
  await act(p, 'theme:clay').click()
  await expect(badge).toHaveText('待同步')
  await nav(p, 'home')
  await badge.click()
  const pop = p.locator('.nl-status-pop')
  await expect(pop).toContainText('仅手动同步')
  await expect(pop).toContainText('上次同步')
  expect(requests).toHaveLength(before)
  await badge.evaluate((el) => {
    const observer = new MutationObserver(() => {
      if (el.textContent?.includes('同步中')) {
        el.setAttribute('data-observed', 'running')
        observer.disconnect()
      }
    })
    observer.observe(el, { childList: true, characterData: true, subtree: true })
  })
  await act(p, 'status:sync').click()
  await expect(badge).toHaveAttribute('data-observed', 'running')
  await expect(badge).toHaveText('已保持最新')
  expect(requests.length).toBeGreaterThan(before)
  await act(p, 'status:settings').click()
  await expect(p).toHaveURL(/#\/settings\/sync$/)
  await expect(panel(p)).toBeFocused()
  await expect(pop).toBeHidden()
})

test('S3 手动模式重开、联网和前台均不请求，点一次同步，跨标签切换并删除凭据', async ({ page: p }) => {
  const { requests, errors } = await begin(p)
  await expect(act(p, 'sync:auto')).toHaveAttribute('aria-pressed', 'true')
  await act(p, 'sync:manual').click()
  await expect(act(p, 'sync:manual')).toHaveAttribute('aria-pressed', 'true')
  await act(p, 's3:connect').click()
  await stage(p, 'confirm')
  await expect(panel(p)).not.toContainText('自动连接')
  await act(p, 'sync:confirm').click()
  await stage(p, 'done')
  const before = requests.length
  await p.reload()
  await expect(act(p, 'sync:manual')).toHaveAttribute('aria-pressed', 'true')
  await expect(act(p, 'sync:now')).toBeEnabled()
  await expect(panel(p)).toContainText('已关联')
  await p.evaluate(() => {
    window.dispatchEvent(new Event('online'))
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await p.clock.fastForward(120000)
  expect(requests).toHaveLength(before)
  await act(p, 'status').click()
  await expect(act(p, 'status')).toHaveText('已关联')
  await act(p, 'status:sync').click()
  await stage(p, 'done')
  await p.keyboard.press('Escape')
  await expect(act(p, 'status')).toHaveText('已保持最新')
  expect(requests[before]).toBe('GET list')
  const after = requests.length
  await p.clock.fastForward(120000)
  const other = await p.context().newPage()
  await other.goto(p.url())
  await expect(act(other, 'sync:manual')).toHaveAttribute('aria-pressed', 'true')
  expect(requests).toHaveLength(after)
  await act(other, 'sync:auto').click()
  await stage(other, 'done')
  await expect(act(p, 'sync:auto')).toHaveAttribute('aria-pressed', 'true')
  expect(requests.length).toBeGreaterThan(after)
  await act(other, 'sync:delete').click()
  await submit(other)
  await expect(act(other, 's3:connect')).toBeVisible()
  await p.bringToFront()
  await expect(act(p, 's3:connect')).toBeVisible()
  const removed = requests.length
  await p.clock.fastForward(120000)
  expect(requests).toHaveLength(removed)
  expect(await deviceContents(p)).not.toContain('ciphertext')
  expect(errors).toEqual([])
})

test('S3 自动模式离线启动时保留连接，联网自动补同步', async ({ page: p }) => {
  const { requests } = await begin(p)
  await act(p, 's3:connect').click()
  await stage(p, 'confirm')
  await act(p, 'sync:confirm').click()
  await stage(p, 'done')
  const before = requests.length
  await p.addInitScript(() =>
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true }),
  )
  await p.reload()
  await stage(p, 'error')
  await expect(panel(p)).toContainText('当前离线')
  await expect(act(p, 'status')).toHaveText('离线中')
  expect(requests).toHaveLength(before)
  await p.evaluate(() => {
    Object.defineProperty(navigator, 'onLine', { value: true })
    window.dispatchEvent(new Event('online'))
  })
  await p.clock.fastForward(1500)
  await stage(p, 'done')
  expect(requests[before]).toBe('GET list')
})

test('本次使用只保留 S3 地址，刷新后不会自动发送请求', async ({ page: p }) => {
  const { requests } = await begin(p)
  await p.locator('#s3-persist').uncheck()
  await act(p, 's3:connect').click()
  await stage(p, 'confirm')
  await act(p, 'sync:confirm').click()
  await stage(p, 'done')
  expect(await deviceContents(p)).not.toContain('ciphertext')
  const previous = requests.length
  await p.reload()
  await expect(p.locator('#s3-endpoint')).toHaveValue(target.endpoint)
  await expect(p.locator('#s3-secret-key')).toHaveValue('')
  await expect(panel(p)).toContainText('需要重新连接')
  expect(requests).toHaveLength(previous)
})

// Change the stored head without notifying the running tab.
async function changeSavedS3(p: Page, action: 'delete' | 'corrupt') {
  await p.evaluate(async (action) => {
    const db = await new Promise<IDBDatabase>((resolve) => {
      const req = indexedDB.open('nianlun-journal')
      req.onsuccess = () => resolve(req.result)
    })
    await new Promise<void>((resolve) => {
      const tx = db.transaction('meta', 'readwrite')
      const store = tx.objectStore('meta')
      const head = store.get('head')
      head.onsuccess = () => {
        if (action === 'delete') {
          delete head.result.savedS3
          head.result.autoS3 = false
          head.result.linked = false
          head.result.revision++
        } else head.result.savedS3.ciphertext = 'AAAA'
        store.put(head.result, 'head')
      }
      tx.oncomplete = () => resolve()
    })
    db.close()
  }, action)
}

test('断开后凭据被其他标签删除，旧页面点恢复不会发出探测请求', async ({ page: p }) => {
  const { requests } = await begin(p)
  await act(p, 's3:connect').click()
  await stage(p, 'confirm')
  await act(p, 'sync:confirm').click()
  await stage(p, 'done')
  await act(p, 'sync:disconnect').click()
  await submit(p)
  await stage(p, 'idle')
  const previous = requests.length
  await changeSavedS3(p, 'delete')
  await act(p, 'sync:restore').click()
  await expect(act(p, 's3:connect')).toBeVisible()
  expect(requests).toHaveLength(previous)
})

test('漏收其他标签页的删除通知时，打开状态会核对本机凭据，不访问 S3', async ({ page: p }) => {
  const { requests } = await begin(p)
  await act(p, 'sync:manual').click()
  await act(p, 's3:connect').click()
  await stage(p, 'confirm')
  await act(p, 'sync:confirm').click()
  await stage(p, 'done')
  const previous = requests.length
  await changeSavedS3(p, 'delete')
  await expect(act(p, 'status')).toHaveText('已保持最新')
  await act(p, 'status').click()
  await expect(act(p, 'status')).toHaveText('仅本机')
  await expect(act(p, 'status:sync')).toHaveCount(0)
  await expect(act(p, 's3:connect')).toBeVisible()
  expect(requests).toHaveLength(previous)
})

test('S3 加密失败不会退回明文，密文损坏时拒绝自动连接且本机可用', async ({ page: p }) => {
  const { requests } = await begin(p)
  await act(p, 's3:connect').click()
  await stage(p, 'confirm')
  await p.evaluate(() =>
    Object.defineProperty(crypto.subtle, 'encrypt', {
      value: () => Promise.reject(new Error('Storage unavailable')),
      configurable: true,
    }),
  )
  await act(p, 'sync:confirm').click()
  await expect(panel(p)).toContainText('无法加密保存')
  expect(requests).toEqual(['GET probe'])
  const disk = await deviceContents(p)
  for (const value of Object.values(keys)) expect(disk).not.toContain(value)
  await p.evaluate(() => Reflect.deleteProperty(crypto.subtle, 'encrypt'))
  await act(p, 'sync:confirm').click()
  await stage(p, 'done')
  await changeSavedS3(p, 'corrupt')
  const previous = requests.length
  await p.reload()
  await stage(p, 'error')
  await expect(panel(p)).toContainText('无法解密')
  expect(requests).toHaveLength(previous)
  await nav(p, 'home')
  await expect(sum(p)).toHaveText('40')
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
    await expect(act(p, 'sync:disconnect')).toHaveCount(0)
  }
  state.fault = 'loop'
  await act(p, 's3:connect').click()
  await stage(p, 'confirm')
  await act(p, 'sync:confirm').click()
  await stage(p, 'error')
  expect(requests.filter((r) => r === 'GET list')).toHaveLength(2)
  expect(bodies).toHaveLength(0)
  await act(p, 'sync:disconnect').click()
  await submit(p)
  await act(p, 'sync:webdav').click()
  const before = requests.length
  await p.clock.fastForward(120000)
  expect(requests).toHaveLength(before)
  await expect(panel(p)).toHaveAttribute('data-provider', 'webdav')
  expect(errors).toEqual([])
})

test('S3 凭据备份独立导出，错误文件不覆盖，删除后可恢复并重新确认', async ({ page: p }) => {
  const { requests, errors } = await begin(p)
  const passphrase = '备份口令 differs from service credentials'
  await act(p, 'sync:manual').click()
  await act(p, 's3:connect').click()
  await stage(p, 'confirm')
  await act(p, 'sync:confirm').click()
  await stage(p, 'done')
  await act(p, 'credentials:export').click()
  await p.locator('#credentials-passphrase').fill(passphrase)
  await p.locator('#credentials-repeat').fill(passphrase)
  const [download] = await Promise.all([p.waitForEvent('download'), submit(p)])
  expect(download.suggestedFilename()).toMatch(/^年轮凭据-S3-.*\.json$/)
  const json = await file(p)
  const input = p.locator('#credentials-upload')
  const active = await deviceContents(p)
  await input.setInputFiles(await download.path())
  await p.locator('#credentials-passphrase').fill(passphrase)
  await submit(p)
  await expect(p.locator('dialog[open]')).toContainText('此服务正在使用')
  await act(p, 'close').click()
  expect(await deviceContents(p)).toBe(active)
  await act(p, 'sync:disconnect').click()
  await submit(p)
  const count = requests.length
  await input.setInputFiles({
    name: 'journal.json',
    mimeType: 'application/json',
    buffer: Buffer.from(json),
  })
  await p.locator('#credentials-passphrase').fill(passphrase)
  await submit(p)
  await expect(p.locator('dialog[open]')).toContainText('无法解密')
  await act(p, 'close').click()
  await act(p, 'sync:delete').click()
  await submit(p)
  await expect(act(p, 's3:connect')).toBeVisible()
  await input.setInputFiles(await download.path())
  await p.locator('#credentials-passphrase').fill(passphrase)
  await submit(p)
  await expect(p.locator('dialog[open]')).toContainText(target.bucket)
  await expect(p.locator('#credentials-enable')).toBeChecked()
  await p.locator('#credentials-enable').uncheck()
  await submit(p)
  await expect(act(p, 'sync:restore')).toBeVisible()
  const local = await deviceContents(p)
  for (const value of [passphrase, ...Object.values(keys)]) expect(local + json).not.toContain(value)
  expect(requests).toHaveLength(count)
  await act(p, 'sync:restore').click()
  await stage(p, 'confirm')
  expect(requests.slice(count)).toEqual(['GET probe'])
  await act(p, 'sync:confirm').click()
  await stage(p, 'done')
  expect(errors).toEqual([])
})

test('S3 和 WebDAV 都能保存和独立测试，切换必须手动确认，删备用凭据不影响当前服务', async ({
  page: p,
}) => {
  test.setTimeout(60000)
  const cloud = new TestDAV()
  await cloud.start()
  try {
    await p.setViewportSize({ width: 320, height: 620 })
    const { requests, errors, state } = await begin(p)
    await act(p, 's3:connect').click()
    await stage(p, 'confirm')
    await act(p, 'sync:confirm').click()
    await stage(p, 'done')
    const active = (name: string) => expect(panel(p)).toHaveAttribute('data-active', name)
    await active('s3')
    await expect(act(p, 'sync:s3')).toContainText('已启用')
    const before = requests.length
    await act(p, 'sync:test').click()
    await expect(panel(p)).toContainText('未测试写入')
    expect(requests.slice(before)).toEqual(['GET probe'])
    await act(p, 'sync:webdav').click()
    await p.locator('#webdav-endpoint').fill(cloud.endpoint)
    await p.locator('#webdav-folder').fill(cloud.folder)
    await p.locator('#webdav-username').fill(cloud.username)
    await p.locator('#webdav-password').fill(cloud.password)
    await act(p, 'webdav:connect').click()
    await stage(p, 'confirm')
    await expect(act(p, 'sync:confirm')).toHaveText('保存凭据')
    await act(p, 'sync:confirm').click()
    await expect(act(p, 'sync:webdav')).toContainText('已保存')
    await active('s3')
    await expect(act(p, 'sync:restore')).toHaveText('启用同步')
    await expect(act(p, 'status')).toHaveText('已保持最新')
    const local = await deviceContents(p)
    expect(local).toContain('savedS3')
    expect(local).toContain('savedWebDAV')
    for (const secret of [...Object.values(keys), cloud.username, cloud.password, cloud.endpoint])
      expect(local).not.toContain(secret)
    expect(cloud.calls).toEqual(['PROPFIND 0', 'PROPFIND 0 parent'])
    expect(await panel(p).evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    await p.reload()
    await stage(p, 'done')
    await active('s3')
    expect(cloud.calls).toHaveLength(2)
    await act(p, 'sync:webdav').click()
    cloud.status = 401
    await act(p, 'sync:test').click()
    await expect(panel(p)).toContainText('WebDAV 身份验证失败')
    await active('s3')
    await expect(act(p, 'status')).toHaveText('已保持最新')
    await act(p, 'status').click()
    await expect(p.locator('.nl-status-pop b')).toHaveText('S3')
    const prior = requests.length
    await act(p, 'status:sync').click()
    await expect.poll(() => requests.length).toBeGreaterThan(prior)
    await expect(act(p, 'status')).toHaveText('已保持最新')
    await p.keyboard.press('Escape')
    expect(cloud.calls).toHaveLength(3)
    await act(p, 'sync:restore').click()
    await expect.poll(() => cloud.calls.length).toBe(4)
    await stage(p, 'error')
    await active('s3')
    cloud.status = 0
    await act(p, 'sync:test').click()
    await expect(panel(p)).toContainText('可访问上级目录')
    await expect(act(p, 'sync:confirm')).toHaveCount(0)
    await act(p, 'sync:restore').click()
    await stage(p, 'confirm')
    await expect(panel(p)).toContainText('停止 S3 同步并启用 WebDAV')
    await act(p, 'sync:cancel').click()
    await active('s3')
    expect(cloud.exists).toBe(false)
    expect(cloud.calls.every((call) => call.startsWith('PROPFIND 0'))).toBe(true)
    await act(p, 'sync:restore').click()
    await stage(p, 'confirm')
    cloud.status = 403
    await act(p, 'sync:confirm').click()
    await stage(p, 'error')
    await active('s3')
    await expect(panel(p)).toContainText('WebDAV 拒绝访问')
    expect(cloud.calls.at(-1)).toBe('MKCOL')
    expect(cloud.exists).toBe(false)
    cloud.status = 0
    await act(p, 'sync:restore').click()
    await stage(p, 'confirm')
    await act(p, 'sync:confirm').click()
    await stage(p, 'done')
    await active('webdav')
    await expect(act(p, 'sync:s3')).toContainText('已保存')
    const switched = requests.length
    expect(cloud.writes).toBe(1)
    await p.reload()
    await stage(p, 'done')
    await active('webdav')
    await act(p, 'sync:s3').click()
    const background = cloud.calls.length
    await p.clock.fastForward(100000)
    await expect.poll(() => cloud.calls.slice(background)).toEqual(['PROPFIND 1'])
    expect(requests).toHaveLength(switched)
    state.fault = 'expired'
    await act(p, 'sync:test').click()
    await expect(panel(p)).toContainText('S3 凭据已过期')
    await active('webdav')
    state.fault = ''
    await act(p, 'sync:restore').click()
    await stage(p, 'confirm')
    await act(p, 'sync:confirm').click()
    await stage(p, 'done')
    await active('s3')
    await act(p, 'sync:webdav').click()
    await act(p, 'sync:delete').click()
    await submit(p)
    await expect(act(p, 'webdav:connect')).toBeVisible()
    await active('s3')
    await expect(act(p, 'status')).toHaveText('已保持最新')
    const after = await deviceContents(p)
    expect(after).toContain('savedS3')
    expect(after).not.toContain('savedWebDAV')
    expect(cloud.files.size).toBe(1)
    expect(cloud.errors).toEqual([])
    expect(errors).toEqual([])
  } finally {
    cloud.stop()
  }
})
test('导入另一服务的备用凭据不联网，手动模式的启用状态在各标签页一致', async ({ page: p }) => {
  const { requests, errors } = await begin(p)
  await act(p, 'sync:manual').click()
  await act(p, 's3:connect').click()
  await stage(p, 'confirm')
  await act(p, 'sync:confirm').click()
  await stage(p, 'done')
  const count = requests.length
  const cloud = new TestDAV()
  await cloud.start()
  try {
    const passphrase = 'separate credential backup'
    const data = await exportCredentials(
      {
        provider: 'webdav',
        target: { endpoint: cloud.endpoint, folder: cloud.folder },
        credentials: { username: cloud.username, password: cloud.password },
      },
      passphrase,
    )
    await p.locator('#credentials-upload').setInputFiles({
      name: 'test.json',
      mimeType: 'application/json',
      buffer: Buffer.from(data),
    })
    await p.locator('#credentials-passphrase').fill(passphrase)
    await submit(p)
    await expect(p.locator('dialog[open]')).toContainText(cloud.username)
    await expect(p.locator('#credentials-enable')).toHaveCount(0)
    await submit(p)
    await expect(act(p, 'sync:restore')).toBeEnabled()
    await expect(panel(p)).toHaveAttribute('data-active', 's3')
    await act(p, 'credentials:export').click()
    await expect(p.locator('dialog[open]')).toContainText('导出 WebDAV 凭据')
    await act(p, 'close').click()
    const other = await p.context().newPage()
    await other.goto(p.url())
    await expect(act(other, 'sync:now')).toBeEnabled()
    await act(other, 'sync:webdav').click()
    expect(cloud.calls).toEqual([])
    await act(other, 'sync:restore').click()
    await stage(other, 'confirm')
    await p.bringToFront()
    await act(p, 'sync:delete').click()
    await submit(p)
    await expect(act(other, 'webdav:connect')).toBeVisible()
    await expect(act(other, 'sync:confirm')).toHaveCount(0)
    expect(cloud.exists).toBe(false)
    await act(p, 'sync:s3').click()
    await act(p, 'sync:disconnect').click()
    await submit(p)
    await stage(p, 'idle')
    await act(p, 'sync:webdav').click()
    for (const key of ['endpoint', 'folder', 'username', 'password'] as const)
      await p.locator('#webdav-' + key).fill(cloud[key])
    await act(p, 'webdav:connect').click()
    await stage(p, 'confirm')
    await expect(act(p, 'sync:confirm')).toHaveText('保存凭据')
    await act(p, 'sync:confirm').click()
    await expect(act(p, 'sync:restore')).toBeEnabled()
    await expect(act(p, 'status')).toHaveText('仅本机')
    await act(p, 'sync:restore').click()
    await stage(p, 'confirm')
    await act(p, 'sync:confirm').click()
    await stage(p, 'done')
    await other.bringToFront()
    await expect(panel(other)).toHaveAttribute('data-active', 'webdav')
    await expect(act(other, 'sync:manual')).toHaveAttribute('aria-pressed', 'true')
    await expect(act(other, 'sync:s3')).toContainText('已保存')
    expect(requests).toHaveLength(count)
    expect(cloud.writes).toBe(1)
    expect(cloud.errors).toEqual([])
    expect(errors).toEqual([])
    await other.close()
  } finally {
    cloud.stop()
  }
})
