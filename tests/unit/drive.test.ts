import { describe, expect, it, vi } from 'vitest'
import { openDrive } from '../../src/sync/drive'
import { fixture, entry } from '../fixtures'
import { uid } from '../../src/domain/model'
import { MAX_BYTES } from '../../src/domain/backup'

const json = (data: unknown, status = 200) => Response.json(data, { status })
const about = (permissionId = 'driveId') =>
  json({ user: { permissionId, emailAddress: 'qa@example.test' } })
const signal = new AbortController().signal
const token = 'memory-only-test'
const actor = uid()
const path = 'https://www.googleapis.com/drive/v3'
const upload = 'https://www.googleapis.com/upload/drive/v3/files'
const name = 'nianlun-v2-' + actor + '.json'
const data = fixture([entry('hello', { note: '原始记录 😀' })])
describe('Drive v3 transport with local HTTP responses', () => {
  it('文件与授权限于专属目录和 HTTPS 请求头，新增、分页、校验缓存和原文件更新', async () => {
    let stored = '',
      version = 0,
      reads = 0
    const send = vi.fn(async (url: string, options: RequestInit) => {
      const u = new URL(url)
      expect(u.origin).toBe('https://www.googleapis.com')
      expect(url).not.toContain(token)
      expect(new Headers(options.headers).get('Authorization')).toBe('Bearer ' + token)
      expect(options).toMatchObject({
        cache: 'no-store',
        credentials: 'omit',
        redirect: 'error',
        referrerPolicy: 'no-referrer',
      })
      if (url.startsWith(path + '/about?')) return about()
      if (url.startsWith(upload + '?')) {
        expect(options.method).toBe('POST')
        expect(u.searchParams.get('uploadType')).toBe('multipart')
        const body = options.body as Blob
        const boundary = body.type.split('boundary=')[1]
        const parts = (await body.text()).split('--' + boundary)
        expect(parts.length).toBe(4)
        expect(JSON.parse(parts[1].split('\r\n\r\n')[1])).toEqual({
          name,
          parents: ['appDataFolder'],
          mimeType: 'application/json',
        })
        stored = parts[2].split('\r\n\r\n')[1].trim()
        expect(stored).not.toContain('qa@example.test')
        expect(stored).not.toContain(token)
        expect(stored).not.toContain('driveId')
        version++
        return json({ id: 'one' })
      }
      if (url.startsWith(upload + '/one?')) {
        expect(options.method).toBe('PATCH')
        expect(u.searchParams.get('uploadType')).toBe('media')
        stored = await (options.body as Blob).text()
        version++
        return json({ id: 'one' })
      }
      if (url === path + '/files/one?alt=media') {
        reads++
        return new Response(stored)
      }
      expect(u.pathname).toBe('/drive/v3/files')
      expect(u.searchParams.get('spaces')).toBe('appDataFolder')
      expect(u.searchParams.get('q')).toContain('trashed = false')
      return u.searchParams.get('pageToken') === 'second'
        ? json({ files: [{ id: 'one', name, version: String(version) }] })
        : json({ nextPageToken: 'second', files: [{ id: 'ignored', name: 'other.txt' }] })
    })
    const cloud = await openDrive(token, signal, send)
    expect(cloud.owner).toMatch(/^[a-f0-9]{64}$/)
    expect(cloud.label).toBe('qa@example.test')
    await cloud.write(actor, undefined, data, signal)
    const a = await cloud.read(signal)
    expect(a).toHaveLength(1)
    expect(a[0].rows).toEqual(data)
    await cloud.read(signal)
    expect(reads).toBe(1)
    await cloud.write(actor, 'one', fixture(), signal)
    expect((await cloud.read(signal))[0].rows).toEqual(fixture())
    expect(reads).toBe(2)
    version++
    // Deliberately make the writer in the body differ from the listed one.
    const raw = JSON.parse(stored)
    raw.drive.writer = uid()
    stored = JSON.stringify(raw)
    await expect(cloud.read(signal)).rejects.toMatchObject({ code: 'invalid' })
  })
  it('错误账号的响应不会读取、列出或写入手记', async () => {
    const send = vi.fn().mockResolvedValueOnce(about()).mockResolvedValueOnce(about('other'))
    const cloud = await openDrive(token, signal, send)
    await expect(cloud.read(signal)).rejects.toMatchObject({ code: 'wrong-account' })
    expect(send).toHaveBeenCalledTimes(2)
  })
  it.each([
    [401, 'invalidCredentials', 'expired'],
    [403, 'storageQuotaExceeded', 'quota'],
    [403, 'SERVICE_DISABLED', 'configuration'],
    [403, 'rateLimitExceeded', 'network'],
    [403, 'insufficientPermissions', 'denied'],
    [429, 'slow', 'network'],
    [503, 'unavailable', 'network'],
  ] as const)('HTTP %d %s 映射为可读状态', async (status, reason, code) => {
    await expect(
      openDrive(token, signal, async () => json({ error: { reason } }, status)),
    ).rejects.toMatchObject({ code })
  })
  it('拒绝不完整的列表、循环页、超大或未来格式的文件', async () => {
    for (const [response, code] of [
      [{ files: [], incompleteSearch: true }, 'network'],
      [{ files: [], nextPageToken: 'same' }, 'invalid'],
      [{ files: [{ id: 'one', name, size: String(MAX_BYTES + 1) }] }, 'invalid'],
      [{ files: [{ id: 'one', name: name.replace('-v2-', '-v3-') }] }, 'invalid'],
      [{ files: [{ id: '../other', name }] }, 'invalid'],
    ] as const) {
      const cloud = await openDrive(token, signal, async (url) =>
        url.includes('/about?') ? about() : json(response),
      )
      await expect(cloud.read(signal)).rejects.toMatchObject({ code })
    }
  })
  it('网络中断或取消时不泄漏底层响应', async () => {
    const ctl = new AbortController()
    const result = openDrive(
      token,
      ctl.signal,
      async (_u, options) =>
        new Promise<Response>((_, reject) => {
          options.signal!.addEventListener('abort', () => reject(new Error('private')))
        }),
    )
    ctl.abort()
    await expect(result).rejects.toMatchObject({ code: 'cancelled' })
    await expect(
      openDrive(token, signal, async () => {
        throw new TypeError('private')
      }),
    ).rejects.toMatchObject({ message: 'network' })
  })
  it('大于 5 MB 时使用上传会话，非法 Location 不携带令牌重定向', async () => {
    const big = fixture(
      Array.from({ length: 900 }, (_, i) => entry('r' + i, { note: '琴'.repeat(1980) })),
    )
    const safe = upload + '?uploadType=resumable&upload_id=safe'
    let location = 'https://other.example.test/leak',
      puts = 0
    const send = vi.fn(async (url: string, options: RequestInit) => {
      if (url.startsWith(path + '/about?')) return about()
      if (options.method === 'PUT') {
        expect(url).toBe(safe)
        expect((options.body as Blob).size).toBeGreaterThan(5_000_000)
        puts++
        return json({ id: 'one' })
      }
      expect(url).toBe(upload + '?uploadType=resumable&fields=id')
      expect(Number(new Headers(options.headers).get('X-Upload-Content-Length'))).toBeGreaterThan(
        5_000_000,
      )
      return new Response(null, { headers: { Location: location } })
    })
    const cloud = await openDrive(token, signal, send)
    await expect(cloud.write(actor, undefined, big, signal)).rejects.toMatchObject({ code: 'invalid' })
    expect(puts).toBe(0)
    location = safe
    await cloud.write(actor, undefined, big, signal)
    expect(puts).toBe(1)
  })
})
