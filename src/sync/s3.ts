import { MAX_BYTES } from '../domain/backup'
import { sha256 } from '../domain/hash'
import { request, type Request } from './http'
import { decode, payload, replicaName, replicaWriter } from './replica'
import { SyncError, type Account, type Cloud, type Problem, type Replica } from './service'
import { encode, signS3, type S3Credentials } from './sigv4'

export interface S3Target {
  endpoint: string
  region: string
  bucket: string
  prefix: string
  pathStyle: boolean
}

export const defaultTarget: S3Target = {
  endpoint: '',
  region: 'us-east-1',
  bucket: '',
  prefix: 'nianlun',
  pathStyle: true,
}

export class TargetError extends SyncError {
  constructor(readonly field: keyof S3Target) {
    super('configuration')
  }
}
function configuration(field: keyof S3Target): never {
  throw new TargetError(field)
}
function invalid(): never {
  throw new SyncError('invalid')
}

// Only this allowlist of non-secret settings may be saved on the device.
export function normalizeTarget(input: S3Target): S3Target {
  const region = input.region.trim()
  const bucket = input.bucket.trim()
  const prefix = input.prefix.trim().replace(/^\/+|\/+$/g, '')
  const pathStyle = input.pathStyle
  const suffix = region.startsWith('cn-') ? '.amazonaws.com.cn' : '.amazonaws.com'
  const endpoint = input.endpoint.trim() || 'https://s3.' + region + suffix
  if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(region)) configuration('region')
  if (typeof pathStyle !== 'boolean') configuration('pathStyle')
  if (
    !/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket) ||
    bucket.includes('..') ||
    /^\d+\.\d+\.\d+\.\d+$/.test(bucket)
  )
    configuration('bucket')
  if (
    prefix.split('/').some((part) => !part || part === '..' || part === '.') ||
    /[\\\x00-\x1f\x7f]/.test(prefix) ||
    new TextEncoder().encode(prefix).length > 950
  )
    configuration('prefix')
  // No embedded credentials, queries, base paths or redirects. Local HTTP is
  // for testing with a loopback MinIO server only.
  if (!/^https?:\/\/[^\s/?#@\\]+\/?$/i.test(endpoint)) configuration('endpoint')
  let url: URL
  try {
    url = new URL(endpoint)
  } catch {
    return configuration('endpoint')
  }
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if (url.protocol !== 'https:' && !loopback) configuration('endpoint')
  if (
    !pathStyle &&
    (loopback || bucket.includes('.') || /^[\d.]+$/.test(url.hostname) || url.hostname.includes(':'))
  )
    configuration('pathStyle')
  return { endpoint: url.origin, region, bucket, prefix, pathStyle }
}

function s3Problem(status: number, text: string): Problem {
  const code = /<Code>(\w+)<\/Code>/.exec(text)?.[1]
  if (code === 'ExpiredToken' || code === 'InvalidToken' || status === 401) return 'expired'
  if (code === 'RequestTimeTooSkewed' || code === 'RequestExpired') return 's3-clock'
  if (code === 'SignatureDoesNotMatch' || code === 'InvalidAccessKeyId') return 's3-signature'
  if (code === 'NoSuchBucket') return 's3-bucket'
  if (code === 'QuotaExceeded' || code === 'StorageFull' || status === 507) return 'quota'
  if (code === 'AuthorizationHeaderMalformed' || code === 'PermanentRedirect' || status === 400)
    return 'configuration'
  if (status === 403) return 'denied'
  if (status === 409 || status === 412) return 'busy'
  if ([404, 408, 429].includes(status) || status >= 500) return 'network'
  return 'invalid'
}

const filePrefix = 'nianlun-v'
function listing(text: string, bucket: string, folder: string) {
  const prefix = folder + filePrefix
  if (/<!DOCTYPE/i.test(text)) invalid()
  const doc = new DOMParser().parseFromString(text, 'application/xml')
  const root = doc.documentElement
  if (root.localName !== 'ListBucketResult' || doc.querySelector('parsererror')) invalid()
  const field = (item: Element, key: string) =>
    Array.from(item.children).find((node) => node.localName === key)?.textContent
  if (field(root, 'Name') !== bucket || field(root, 'Prefix') !== prefix) invalid()
  const truncated = field(root, 'IsTruncated')
  if (truncated !== 'true' && truncated !== 'false') invalid()
  const next = field(root, 'NextContinuationToken')
  if (truncated === 'true' && !next) invalid()
  const items = Array.from(root.children).filter((item) => item.localName === 'Contents')
  const count = field(root, 'KeyCount')
  if (count != null && count !== String(items.length)) invalid()
  const files = []
  for (const item of items) {
    const key = field(item, 'Key')
    const size = field(item, 'Size')
    if (!key?.startsWith(prefix) || !size || !/^\d+$/.test(size)) invalid()
    const actor = replicaWriter(key.slice(folder.length), Number(size))
    if (!actor) continue
    const tag = field(item, 'ETag')
    if (!tag || !/^"[\w.-]+"$/.test(tag)) invalid()
    files.push({ actor, key, tag })
  }
  return { files, next: truncated === 'true' ? next : null }
}

export interface S3Cloud extends Account, Cloud {
  readonly provider: 's3'
  probe(signal: AbortSignal): Promise<void>
}

export async function openS3(
  input: S3Target,
  keys: S3Credentials,
  send: Request = fetch,
): Promise<S3Cloud> {
  if (!crypto.subtle) throw new SyncError('insecure')
  const { endpoint, region, bucket, prefix, pathStyle } = normalizeTarget(input)
  const credentials = {
    accessKeyId: keys.accessKeyId.trim(),
    secretAccessKey: keys.secretAccessKey.trim(),
    sessionToken: keys.sessionToken?.trim(),
  }
  if (
    !/^[A-Za-z0-9_.+=@-]{1,128}$/.test(credentials.accessKeyId) ||
    !credentials.secretAccessKey ||
    /[\r\n]/.test(credentials.secretAccessKey) ||
    (credentials.sessionToken && !/^[\x21-\x7e]+$/.test(credentials.sessionToken))
  )
    throw new SyncError('configuration')
  const host = new URL(endpoint)
  if (!pathStyle) host.hostname = bucket + '.' + host.hostname
  const base = host.origin + (pathStyle ? '/' + bucket : '')
  const folder = prefix + '/'
  const filter = folder + filePrefix
  const owner = await sha256('nianlun:s3:v1:' + JSON.stringify([endpoint, bucket, prefix]))
  const cache = new Map<string, { tag: string; replica: Replica }>()
  const call = async (signal: AbortSignal, url: URL, limit: number, body?: Blob, tag?: string) => {
    if (signal.aborted) throw new SyncError('cancelled')
    const headers = await signS3(
      url,
      region,
      credentials,
      body,
      body
        ? tag
          ? { name: 'if-match', value: tag }
          : { name: 'if-none-match', value: '*' }
        : undefined,
    )
    return request(
      send,
      host.origin,
      signal,
      url.href,
      {
        method: body ? 'PUT' : 'GET',
        headers,
        body,
      },
      s3Problem,
      limit,
    )
  }
  async function list(signal: AbortSignal, max: number, token?: string) {
    const url = new URL(base + '/')
    // URLSearchParams serializes spaces as +. S3 expects the same %20 as in the signature.
    url.search = 'list-type=2&max-keys=' + max + '&prefix=' + encode(filter)
    if (token) url.search += '&continuation-token=' + encode(token)
    const { text } = await call(signal, url, 1024 * 1024)
    return listing(text, bucket, folder)
  }
  const objectURL = (key: string) => new URL(base + '/' + key.split('/').map(encode).join('/'))
  return {
    provider: 's3',
    owner,
    label: endpoint + ' · ' + bucket + '/' + folder,
    async probe(signal) {
      // Test ListBucket only. Never GET or PUT a hand-written journal until confirmed.
      await list(signal, 1)
    },
    async read(signal) {
      const seen = new Set<string>()
      const pages = new Set<string>()
      const replicas: Replica[] = []
      let token: string | undefined
      do {
        const { files, next } = await list(signal, 100, token)
        for (const { actor, key, tag } of files) {
          if (seen.has(key)) invalid()
          seen.add(key)
          const cached = cache.get(key)
          if (cached?.tag === tag) {
            replicas.push(cached.replica)
            continue
          }
          const { text } = await call(signal, objectURL(key), MAX_BYTES)
          const replica = { fileId: key, actor, rows: await decode('s3', text, owner, actor) }
          replicas.push(replica)
          cache.set(key, { tag, replica })
        }
        token = next || undefined
        if (token && pages.has(token)) invalid()
        if (token) pages.add(token)
      } while (token)
      for (const key of cache.keys()) if (!seen.has(key)) cache.delete(key)
      return replicas
    },
    async write(actor, fileId, rows, signal) {
      const key = folder + replicaName(actor)
      const cached = cache.get(key)
      if (fileId !== undefined && (key !== fileId || !cached)) invalid()
      const body = await payload('s3', rows, owner, actor)
      const { text } = await call(signal, objectURL(key), 64000, body, cached?.tag)
      if (text.trim()) invalid()
      cache.delete(key)
    },
  }
}
