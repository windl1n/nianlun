import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { uid } from '../../src/domain/model'
import { exportFile, MAX_BYTES } from '../../src/domain/backup'
import { openSaved, sealCredentials } from '../../src/storage/credentials'
import { decode, payload, replicaName } from '../../src/sync/replica'
import { normalizeWebDAV, openWebDAV } from '../../src/sync/webdav'
import { fixture, entry } from '../support/journal'

const target = { endpoint: 'https://DAV.example.org:443/用户/a%40b/', folder: '年轮 + music' }
const credentials = { username: '测试@笔记', password: 'test:口令+ ' }
const rows = fixture([entry('original')])
const actor = uid()
const signal = new AbortController().signal

describe('WebDAV', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('同一目录与用户允许轮换应用密码，服务、路径、用户任一变化均改变绑定', async () => {
    const { owner } = await openWebDAV(target, credentials)
    const changed = await openWebDAV(
      { ...target, endpoint: 'https://dav.example.org/%E7%94%A8%E6%88%B7/a@b' },
      { ...credentials, password: 'new pass' },
    )
    expect(changed.owner).toBe(owner)
    for (const options of [{ endpoint: 'https://dav.example.org/' }, { folder: '别处' }])
      expect((await openWebDAV({ ...target, ...options }, credentials)).owner).not.toBe(owner)
    expect((await openWebDAV(target, { ...credentials, username: 'other' })).owner).not.toBe(owner)
  })

  it('拒绝明文传输、URL 中的凭据、查询、歧义路径和非法账号，不发请求', async () => {
    const send = vi.fn()
    for (const endpoint of [
      'http://dav.example.org/',
      'http://192.168.1.2/',
      'ftp://host/',
      'https://user:pass@host/dav/',
      'https://host/dav?token=x',
      'https://host/dav#abc',
      'https://host/a/%2E./b/',
      'https://host/%2f',
      'https://host/%5C',
      'https://host//a',
      'https://host/..',
      'https://host/%ff',
      'https://host/./folder',
    ])
      await expect(openWebDAV({ ...target, endpoint }, credentials, send)).rejects.toMatchObject({
        field: 'endpoint',
      })
    for (const folder of [' ', '.', '..', 'a/b', 'a\\b', '年'.repeat(86)])
      expect(() => normalizeWebDAV({ ...target, folder }, credentials)).toThrow()
    for (const username of ['', 'a:b', 'a\nb'])
      expect(() => normalizeWebDAV(target, { ...credentials, username })).toThrow()
    for (const password of ['', 'x\r\ny'])
      expect(() => normalizeWebDAV(target, { ...credentials, password })).toThrow()
    expect(send).not.toHaveBeenCalled()
  })

  it('只将 UTF-8 Basic 凭据放入请求头，不跟随重定向或传播底层错误', async () => {
    const requests: Request[] = []
    const cloud = await openWebDAV(target, credentials, async (url, options) => {
      requests.push(new Request(url, options))
      throw new Error(credentials.password)
    })
    await expect(cloud.probe(signal)).rejects.toMatchObject({ message: 'network' })
    expect(requests).toHaveLength(1)
    const [req] = requests
    expect(decodeURIComponent(req.url)).toBe('https://dav.example.org/用户/a@b/年轮 + music/')
    expect(req.method).toBe('PROPFIND')
    expect(req.headers.get('depth')).toBe('0')
    expect(req.headers.get('authorization')).toEqual(
      'Basic ' + Buffer.from(credentials.username + ':' + credentials.password).toString('base64'),
    )
    expect(req.redirect).toBe('error')
    expect(req.credentials).toBe('omit')
    expect(req.cache).toBe('no-store')
    expect(req.referrerPolicy).toBe('no-referrer')
    expect(await req.text()).not.toContain(credentials.password)
    await expect(cloud.probe(AbortSignal.abort())).rejects.toMatchObject({ code: 'cancelled' })
    expect(requests).toHaveLength(1)
  })

  it('分辨登录页、权限、配额、限流、锁定、文件已变化与超大响应', async () => {
    for (const [status, code] of [
      [200, 'invalid'],
      [301, 'webdav-redirect'],
      [401, 'webdav-auth'],
      [403, 'denied'],
      [404, 'webdav-folder'],
      [405, 'webdav-method'],
      [412, 'webdav-conflict'],
      [413, 'quota'],
      [423, 'busy'],
      [429, 'network'],
      [503, 'network'],
      [507, 'quota'],
    ] as const) {
      const cloud = await openWebDAV(
        target,
        credentials,
        async () => new Response('private', { status }),
      )
      await expect(cloud.probe(signal)).rejects.toMatchObject({ message: code })
    }
    const cloud = await openWebDAV(
      target,
      credentials,
      async () =>
        new Response('', {
          status: 207,
          headers: { 'content-length': String(MAX_BYTES + 1) },
        }),
    )
    await expect(cloud.read(signal)).rejects.toMatchObject({ code: 'invalid' })
  })

  it('只写本机文件，禁止无条件覆盖，拒绝未校验、错位或跨服务快照', async () => {
    const send = vi.fn()
    const cloud = await openWebDAV(target, credentials, send)
    await expect(cloud.write(actor, replicaName(uid()), rows, signal)).rejects.toMatchObject({
      code: 'invalid',
    })
    expect(send).not.toHaveBeenCalled()
    const text = await (await payload('webdav', rows, cloud.owner, actor)).text()
    expect(await decode('webdav', text, cloud.owner, actor)).toEqual(rows)
    const { sha256, ...unchecked } = JSON.parse(text)
    expect(sha256).toHaveLength(64)
    for (const bad of [exportFile(rows), JSON.stringify(unchecked), text.replace('original', 'changed')])
      await expect(decode('webdav', bad, cloud.owner, actor)).rejects.toMatchObject({ code: 'invalid' })
    await expect(decode('s3', text, cloud.owner, actor)).rejects.toThrow()
    await expect(decode('webdav', text, '0'.repeat(64), actor)).rejects.toThrow()
    await expect(decode('webdav', text, cloud.owner, uid())).rejects.toThrow()
  })

  it('保存时加密地址和密码，密文不能换服务、位置或部署来源复用', async () => {
    vi.stubGlobal('location', { origin: 'https://example.test' })
    const { owner } = await openWebDAV(target, credentials)
    const login = { provider: 'webdav' as const, target, credentials }
    const saved = await sealCredentials(login, owner)
    for (const value of [...Object.values(credentials), ...Object.values(target)])
      expect(JSON.stringify(saved)).not.toContain(value)
    await expect(openSaved(saved, 'webdav', owner)).resolves.toEqual(login)
    await expect(openSaved(saved, 's3', owner)).rejects.toThrow()
    await expect(openSaved(saved, 'webdav', 'other')).rejects.toThrow()
    vi.stubGlobal('location', { origin: 'https://another.test' })
    await expect(openSaved(saved, 'webdav', owner)).rejects.toThrow()
  })
})
