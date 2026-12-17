import { MAX_BYTES } from '../domain/backup'
import { sha256 } from '../domain/hash'
import { request, type Request } from './http'
import { decode, payload, replicaName, replicaWriter } from './replica'
import { SyncError, type Account, type Cloud, type Problem, type Replica } from './service'

export interface WebDAVTarget {
  endpoint: string
  folder: string
}
export interface WebDAVCredentials {
  username: string
  password: string
}
export class WebDAVFieldError extends SyncError {
  constructor(readonly field: keyof WebDAVTarget | keyof WebDAVCredentials) {
    super('configuration')
  }
}
function invalid(): never {
  throw new SyncError('invalid')
}

function segment(value: string) {
  if (!value || value === '.' || value === '..' || /[/\\\x00-\x1f\x7f]/.test(value)) invalid()
  return encodeURIComponent(value)
}

// Check unparsed segments first. URL would silently collapse /../, including
// encoded dots, and could bind a journal to a different collection.
function directory(input: string) {
  const parts = /^(https?:\/\/[^\s/?#@\\]+)(\/[^?#]*)?$/i.exec(input)
  if (!parts) invalid()
  const url = new URL(parts[1])
  if (url.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) invalid()
  const path = (parts[2] ?? '').replace(/\/$/, '')
  return (
    url.origin +
    path
      .split('/')
      .slice(1)
      .map((part) => '/' + segment(decodeURIComponent(part)))
      .join('') +
    '/'
  )
}

export function normalizeWebDAV(input: WebDAVTarget, login: WebDAVCredentials) {
  let endpoint: string
  try {
    endpoint = directory(input.endpoint.trim())
    if (endpoint.length > 4096) invalid()
  } catch {
    throw new WebDAVFieldError('endpoint')
  }
  const folder = input.folder.trim()
  try {
    segment(folder)
    if (new TextEncoder().encode(folder).length > 255) invalid()
  } catch {
    throw new WebDAVFieldError('folder')
  }
  const username = login.username.trim()
  if (!username || username.length > 256 || /[:\x00-\x1f\x7f]/.test(username))
    throw new WebDAVFieldError('username')
  const password = login.password
  if (!password || password.length > 1024 || /[\x00-\x1f\x7f]/.test(password))
    throw new WebDAVFieldError('password')
  return { target: { endpoint, folder }, credentials: { username, password } }
}

function problem(status: number): Problem {
  if (status === 401) return 'webdav-auth'
  if (status === 403) return 'denied'
  if (status === 404 || status === 409) return 'webdav-folder'
  if (status === 405 || status === 501) return 'webdav-method'
  if (status === 412) return 'webdav-conflict'
  if (status === 423) return 'busy'
  if (status === 507 || status === 413) return 'quota'
  if (status >= 300 && status < 400) return 'webdav-redirect'
  if (status === 408 || status === 429 || status >= 500) return 'network'
  return 'invalid'
}

const properties =
  '<?xml version="1.0" encoding="utf-8"?>' +
  '<d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/><d:getetag/><d:getcontentlength/></d:prop></d:propfind>'
const children = (el: Element, name: string) =>
  Array.from(el.children).filter((child) => child.namespaceURI === 'DAV:' && child.localName === name)
function one(el: Element, name: string) {
  const found = children(el, name)
  if (found.length !== 1) invalid()
  return found[0]
}
function strongTag(tag: string | undefined) {
  return tag && /^"[!#-~]+"$/.test(tag) ? tag : undefined
}

// Never use returned hrefs as request URLs. Accept only this collection and its
// direct members, then reconstruct the file URL from the validated writer id.
function memberName(href: string, base: string) {
  try {
    if (!href || /[?#\\\x00-\x1f]/.test(href) || href.startsWith('//')) invalid()
    const absolute = /^https?:\/\//i.test(href)
      ? href
      : (href.startsWith('/') ? new URL(base).origin : base) + href
    const path = directory(absolute)
    if (path === base) return ''
    if (!path.startsWith(base)) invalid()
    const name = path.slice(base.length, -1)
    if (!name || name.includes('/')) invalid()
    return decodeURIComponent(name)
  } catch {
    invalid()
  }
}

function listing(text: string, base: string) {
  if (/<!DOCTYPE/i.test(text)) invalid()
  const doc = new DOMParser().parseFromString(text, 'application/xml')
  const root = doc.documentElement
  if (
    root.namespaceURI !== 'DAV:' ||
    root.localName !== 'multistatus' ||
    doc.querySelector('parsererror')
  )
    invalid()
  const seen = new Set<string>()
  const files = []
  for (const response of children(root, 'response')) {
    const name = memberName(one(response, 'href').textContent?.trim() ?? '', base)
    if (seen.has(name)) invalid()
    seen.add(name)
    if (name && !/^nianlun-v\d+-/.test(name)) continue
    const props = children(response, 'propstat')
      .filter((part) =>
        /^HTTP\/\d+(?:\.\d+)?\s+200(?:\s|$)/i.test(one(part, 'status').textContent?.trim() ?? ''),
      )
      .map((part) => one(part, 'prop'))
    const get = (key: string) => props.flatMap((prop) => children(prop, key))[0]
    const type = get('resourcetype')
    if (!type || !!children(type, 'collection').length !== !name) invalid()
    if (!name) continue
    const size = get('getcontentlength')?.textContent?.trim()
    if (size && !/^\d+$/.test(size)) invalid()
    const actor = replicaWriter(name, Number(size || 0))
    if (!actor) invalid()
    files.push({ name, actor, tag: strongTag(get('getetag')?.textContent?.trim()) })
  }
  if (!seen.has('')) invalid()
  return files
}

interface WebDAVCloud extends Account, Cloud {
  readonly provider: 'webdav'
  probe(signal: AbortSignal): Promise<'create' | undefined>
  createFolder(signal: AbortSignal): Promise<void>
}

export async function openWebDAV(
  input: WebDAVTarget,
  login: WebDAVCredentials,
  send: Request = fetch,
): Promise<WebDAVCloud> {
  if (!crypto.subtle) throw new SyncError('insecure')
  const { target, credentials } = normalizeWebDAV(input, login)
  const { username, password } = credentials
  const base = target.endpoint + segment(target.folder) + '/'
  const origin = new URL(base).origin
  const owner = await sha256('nianlun:webdav:v1:' + JSON.stringify([base, username]))
  const bytes = new TextEncoder().encode(username + ':' + password)
  const authorization = 'Basic ' + btoa(String.fromCharCode(...bytes))
  function call(
    signal: AbortSignal,
    url: string,
    method: string,
    headers: Record<string, string> = {},
    body?: Blob | string,
  ) {
    const limit = method === 'GET' ? MAX_BYTES : method === 'PROPFIND' ? 1024 * 1024 : 64000
    return request(
      send,
      origin,
      signal,
      url,
      { method, headers: { authorization, ...headers }, body },
      problem,
      limit,
    )
  }
  async function list(signal: AbortSignal, depth: '0' | '1', url = base) {
    const { status, text } = await call(
      signal,
      url,
      'PROPFIND',
      {
        depth,
        'content-type': 'application/xml; charset=utf-8',
      },
      properties,
    )
    if (status !== 207) invalid()
    return listing(text, url)
  }
  async function get(signal: AbortSignal, name: string) {
    const response = await call(signal, base + name, 'GET')
    if (response.status !== 200) invalid()
    return response
  }
  type Cached = { replica: Replica; tag?: string; digest?: string }
  let cache = new Map<string, Cached>()
  return {
    provider: 'webdav',
    owner,
    label: username + ' · ' + decodeURIComponent(base),
    async probe(signal) {
      // Depth 0 checks only the directory itself. No creation before consent.
      try {
        await list(signal, '0')
      } catch (error) {
        if (!(error instanceof SyncError) || error.code !== 'webdav-folder') throw error
        await list(signal, '0', target.endpoint)
        return 'create'
      }
    },
    async createFolder(signal) {
      try {
        const { status } = await call(signal, base, 'MKCOL')
        if (status !== 201) invalid()
      } catch (error) {
        // A second device may have created the directory after the probe.
        if (!(error instanceof SyncError) || error.code !== 'webdav-method') throw error
        await list(signal, '0')
      }
    },
    async read(signal) {
      const files = await list(signal, '1')
      const next = new Map<string, Cached>()
      for (const { name, actor, tag } of files) {
        const cached = cache.get(name)
        if (tag && cached?.tag === tag) {
          next.set(name, cached)
          continue
        }
        const { text, headers } = await get(signal, name)
        const actual = strongTag(headers.get('etag') ?? undefined)
        if (tag && actual && actual !== tag) throw new SyncError('webdav-conflict')
        const rows = await decode('webdav', text, owner, actor)
        next.set(name, {
          replica: { actor, fileId: name, rows },
          tag: actual ?? tag,
          digest: actual || tag ? undefined : await sha256(text),
        })
      }
      cache = next
      return Array.from(cache.values(), ({ replica }) => replica)
    },
    async write(actor, fileId, rows, signal) {
      const name = replicaName(actor)
      const cached = cache.get(name)
      if (fileId !== cached?.replica.fileId) invalid()
      const body = await payload('webdav', rows, owner, actor)
      // Weak/missing ETags cannot be used in If-Match. Recheck the entire
      // single-writer file before replacing it, and never recreate a lost file.
      if (cached && !cached.tag) {
        const current = await get(signal, name)
        if ((await sha256(current.text)) !== cached.digest) throw new SyncError('webdav-conflict')
      }
      const headers: Record<string, string> = { 'content-type': 'application/json' }
      if (cached) headers['if-match'] = cached.tag ?? '*'
      else headers['if-none-match'] = '*'
      cache.delete(name)
      let conflict = false
      try {
        const result = await call(signal, base + name, 'PUT', headers, body)
        if (![200, 201, 204].includes(result.status)) invalid()
      } catch (error) {
        // The browser can retry a PUT whose response was lost. A replay then
        // fails the original precondition even though our exact bytes landed.
        if (!(error instanceof SyncError) || error.code !== 'webdav-conflict') throw error
        conflict = true
      }
      // A proxy or sign-in page can return 200 even when nothing was stored.
      if ((await get(signal, name)).text !== (await body.text()))
        throw new SyncError(conflict ? 'webdav-conflict' : 'invalid')
    },
  }
}
