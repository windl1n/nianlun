import { describe, it, expect, vi } from 'vitest'
import { uid } from '../../src/domain/model'
import { decode, payload, replicaName } from '../../src/sync/replica'
import { defaultTarget, normalizeTarget, openS3 } from '../../src/sync/s3'
import { encode, signS3 } from '../../src/sync/sigv4'
import { fixture, entry } from '../support/journal'

const keys = {
  accessKeyId: 'test-key',
  secretAccessKey: 'test-s3-secret',
  sessionToken: 'test/session+token=',
}
const target = { ...defaultTarget, bucket: 'my-notes', endpoint: 'https://s3.example.org' }
const now = new Date('2026-10-12T03:04:05Z')
const signal = new AbortController().signal
const actor = uid()
const data = fixture([entry('song', { note: '练琴 🎼' })])

describe('S3 Signature V4', () => {
  // Reference values from botocore 1.43.79 S3SigV4Auth with the inputs below.
  it('带临时凭据的分页 GET，端口、中文、加号、空格和查询参数排序', async () => {
    const url = new URL('https://notes.example.org:9443/notes/')
    url.searchParams.set('prefix', '年轮 + 本机/nianlun-v')
    url.searchParams.set('list-type', '2')
    url.searchParams.set('continuation-token', 'a/+=')
    const headers = await signS3(url, 'ap-northeast-1', keys, undefined, undefined, now)
    expect(headers.get('x-amz-security-token')).toBe(keys.sessionToken)
    expect(headers.get('authorization')).toBe(
      'AWS4-HMAC-SHA256 Credential=test-key/20261012/ap-northeast-1/s3/aws4_request, ' +
        'SignedHeaders=host;x-amz-content-sha256;x-amz-date;x-amz-security-token, ' +
        'Signature=8940859ec9bb051c511898db95c3e40d765a09712af986c2527e337a012c0556',
    )
  })
  it('虚拟主机式条件 PUT 签入文件内容、类型、条件与临时凭据', async () => {
    const url = new URL(
      'https://notes.s3.example.org/' + encode('年轮 + (1)') + '/' + encode('记录.json'),
    )
    const body = new Blob(['{"示例":"钢琴"}'], { type: 'application/json' })
    const headers = await signS3(
      url,
      'ap-northeast-1',
      keys,
      body,
      { name: 'if-none-match', value: '*' },
      now,
    )
    expect(headers.get('authorization')).toContain(
      'Signature=4fb2d3157ad95dd5b844e74ad14b4e2d3adefc42364c21033ab34240f4497f83',
    )
    expect(JSON.stringify(Object.fromEntries(headers))).not.toContain(keys.secretAccessKey)
  })
})

describe('S3 存储位置、凭据和快照边界', () => {
  it('规范化时只提取位置，密钥轮换、寻址方式变化不影响归属，桶、目录、服务分别隔离', async () => {
    const dirty = { ...target, ...keys, endpoint: 'https://S3.EXAMPLE.ORG:443/', prefix: '/nianlun/' }
    expect(normalizeTarget(dirty)).toEqual(target)
    const { owner } = await openS3(dirty, keys)
    expect(owner).toMatch(/^[0-9a-f]{64}$/)
    const rotated = await openS3({ ...target, pathStyle: false }, { ...keys, accessKeyId: 'other' })
    expect(rotated.owner).toBe(owner)
    for (const changed of [
      { bucket: 'other' },
      { prefix: 'other' },
      { endpoint: 'https://example.org' },
    ]) {
      expect((await openS3({ ...target, ...changed }, keys)).owner).not.toBe(owner)
    }
    expect(normalizeTarget({ ...target, endpoint: '', region: 'eu-central-1' }).endpoint).toBe(
      'https://s3.eu-central-1.amazonaws.com',
    )
    expect(normalizeTarget({ ...target, endpoint: '', region: 'cn-north-1' }).endpoint).toBe(
      'https://s3.cn-north-1.amazonaws.com.cn',
    )
  })
  it('拒绝不安全的地址、路径、凭据和区域，拒绝向站外转发', async () => {
    const send = vi.fn()
    for (const endpoint of [
      'http://example.org',
      'http://127.0.0.1.example.org',
      'https://user:pass@example.org',
      'https://example.org?key=private',
      'https://example.org#frag',
      'https://example.org/path',
      'ftp://example.org',
      'https://example.org/../',
    ]) {
      await expect(openS3({ ...target, endpoint }, keys, send)).rejects.toMatchObject({
        code: 'configuration',
      })
    }
    for (const invalid of [
      { bucket: '' },
      { bucket: 'foo/bar' },
      { bucket: 'a..b' },
      { prefix: 'notes/../other' },
      { prefix: 'x//y' },
      { prefix: '' },
      { prefix: 'x\\z' },
      { prefix: '笔'.repeat(400) },
      { region: 'test/region' },
      { endpoint: 'http://localhost:9000', pathStyle: false },
    ]) {
      await expect(openS3({ ...target, ...invalid }, keys, send)).rejects.toMatchObject({
        code: 'configuration',
      })
    }
    for (const bad of [{ accessKeyId: 'abc\nxyz' }, { secretAccessKey: '' }, { sessionToken: 'a\rb' }])
      await expect(openS3(target, { ...keys, ...bad }, send)).rejects.toMatchObject({
        code: 'configuration',
      })
    expect(send).not.toHaveBeenCalled()
  })
  it('上传只针对本机条目，写入内容与 URL 都不含凭据，篡改和过期格式不会被合并', async () => {
    const send = vi.fn(async (url: string, init: RequestInit) => {
      expect(url).toBe('https://my-notes.s3.example.org/nianlun/' + replicaName(actor))
      expect(init).toMatchObject({
        method: 'PUT',
        cache: 'no-store',
        credentials: 'omit',
        redirect: 'error',
      })
      expect(new Headers(init.headers).get('If-None-Match')).toBe('*')
      return new Response(null, { status: 200 })
    })
    const cloud = await openS3({ ...target, pathStyle: false }, keys, send)
    await expect(cloud.write('../other', undefined, data, signal)).rejects.toMatchObject({
      code: 'invalid',
    })
    await expect(cloud.write(actor, 'other', data, signal)).rejects.toMatchObject({ code: 'invalid' })
    await cloud.write(actor, undefined, data, signal)
    expect(send).toHaveBeenCalledTimes(1)
    const [url, init] = send.mock.calls[0]
    const text = await (init.body as Blob).text()
    for (const key of Object.values(keys)) expect(text + url).not.toContain(key)
    expect(await decode('s3', text, cloud.owner, actor)).toEqual(data)
    const { sha256, ...without } = JSON.parse(text)
    expect(sha256).toHaveLength(64)
    for (const changed of [
      text.replace('练琴', '游泳'),
      JSON.stringify(without),
      await (await payload('webdav', data, cloud.owner, actor)).text(),
      await (await payload('s3', data, cloud.owner, uid())).text(),
      await (await payload('s3', data, 'f'.repeat(64), actor)).text(),
    ])
      await expect(decode('s3', changed, cloud.owner, actor)).rejects.toMatchObject({ code: 'invalid' })
  })
  it.each([
    [403, 'SignatureDoesNotMatch', 's3-signature'],
    [403, 'RequestTimeTooSkewed', 's3-clock'],
    [403, 'AccessDenied', 'denied'],
    [404, 'NoSuchBucket', 's3-bucket'],
    [403, 'ExpiredToken', 'expired'],
    [400, 'AuthorizationHeaderMalformed', 'configuration'],
    [412, 'PreconditionFailed', 'busy'],
    [503, 'SlowDown', 'network'],
  ])('HTTP %d %s 不暴露原始响应', async (status, reason, code) => {
    const cloud = await openS3(
      target,
      keys,
      async () =>
        new Response('<Error><Code>' + reason + '</Code><Message>private</Message></Error>', { status }),
    )
    await expect(cloud.probe(signal)).rejects.toMatchObject({ code, message: code })
  })
  it('取消请求不发包，中断和超限响应不暴露内容', async () => {
    const send = vi.fn()
    const cloud = await openS3(target, keys, send)
    await expect(cloud.probe(AbortSignal.abort())).rejects.toMatchObject({ code: 'cancelled' })
    expect(send).not.toHaveBeenCalled()
    send.mockRejectedValueOnce(new Error('private'))
    await expect(cloud.probe(signal)).rejects.toMatchObject({ message: 'network' })
    send.mockResolvedValueOnce(new Response('private', { headers: { 'Content-Length': '999999999' } }))
    await expect(cloud.probe(signal)).rejects.toMatchObject({ code: 'invalid' })
  })
})
