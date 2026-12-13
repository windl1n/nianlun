import { z } from '../domain/schema'
import { MAX_BYTES, openDocument, protectFile, exportFile } from '../domain/backup'
import { uid, type Rows } from '../domain/model'
import { SyncError, type Cloud, type Replica } from './service'

export const driveScope = 'https://www.googleapis.com/auth/drive.appdata'
const origin = 'https://www.googleapis.com'
const api = origin + '/drive/v3'
const upload = origin + '/upload/drive/v3/files'
const actorId = z.string().regex(/^[0-9a-f]{32}$/)
const fileId = z.string().regex(/^[\w-]+$/)
const identity = z.object({
  user: z.object({ permissionId: z.string().min(1), emailAddress: z.string().optional() }),
})
const driveFile = z.object({
  id: fileId,
  name: z.string(),
  size: z.string().regex(/^\d+$/).optional(),
  version: z.string().optional(),
  md5Checksum: z.string().optional(),
})
const listing = z.object({
  files: z.array(driveFile),
  nextPageToken: z.string().optional(),
  incompleteSearch: z.boolean().optional(),
})
const header = z.object({
  application: z.literal('nianlun'),
  format: z.literal(2),
  drive: z.object({ version: z.literal(1), writer: actorId, owner: z.string().regex(/^[0-9a-f]{64}$/) }),
})
const created = z.object({ id: fileId })
export interface Account {
  owner: string
  label: string
}
type Request = (url: string, options: RequestInit) => Promise<Response>
type Data = { text: string; location: string | null }
const invalid = () => new SyncError('invalid')

function parse<T>(schema: z.ZodType<T>, text: string): T {
  try {
    return schema.parse(JSON.parse(text))
  } catch {
    throw invalid()
  }
}

async function readText(response: Response, limit: number) {
  if (Number(response.headers.get('content-length')) > limit) throw invalid()
  const stream = response.body?.getReader()
  if (!stream) return ''
  const decoder = new TextDecoder('utf-8', { fatal: true })
  const parts: string[] = []
  let size = 0
  for (;;) {
    const { value, done } = await stream.read()
    if (done) break
    size += value.byteLength
    if (size > limit) {
      await stream.cancel()
      throw invalid()
    }
    parts.push(decoder.decode(value, { stream: true }))
  }
  return parts.join('') + decoder.decode()
}
async function request(
  token: string,
  send: Request,
  signal: AbortSignal,
  url: string,
  init: RequestInit = {},
  limit = 1024 * 1024,
): Promise<Data> {
  if (signal.aborted) throw new SyncError('cancelled')
  // Never follow redirects carrying credentials or reuse session URLs from
  // untrusted origins. Limit the timeout over the response body as well.
  const target = new URL(url)
  if (target.origin !== origin || target.username || target.password) throw invalid()
  const controller = new AbortController()
  const abort = () => controller.abort()
  signal.addEventListener('abort', abort, { once: true })
  const timeout = setTimeout(abort, init.body || limit === MAX_BYTES ? 120000 : 30000)
  try {
    const headers = new Headers(init.headers)
    headers.set('Authorization', 'Bearer ' + token)
    const response = await send(url, {
      ...init,
      headers,
      signal: controller.signal,
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
    })
    if (!response.ok) {
      if (response.status === 401) throw new SyncError('expired')
      if (response.status === 403) {
        const error = await readText(response, 64000)
        if (/rateLimitExceeded|userRateLimitExceeded/i.test(error)) throw new SyncError('network')
        if (/storageQuotaExceeded/i.test(error)) throw new SyncError('quota')
        if (/accessNotConfigured|SERVICE_DISABLED/i.test(error)) throw new SyncError('configuration')
        throw new SyncError('denied')
      }
      if ([404, 408, 409, 429].includes(response.status) || response.status >= 500)
        throw new SyncError('network')
      throw invalid()
    }
    const text = await readText(response, limit)
    if (signal.aborted) throw new SyncError('cancelled')
    return { text, location: response.headers.get('Location') }
  } catch (e) {
    if (signal.aborted) throw new SyncError('cancelled')
    if (e instanceof SyncError) throw e
    throw new SyncError('network')
  } finally {
    clearTimeout(timeout)
    signal.removeEventListener('abort', abort)
  }
}
async function identify(token: string, send: Request, signal: AbortSignal): Promise<Account> {
  const result = await request(
    token,
    send,
    signal,
    api + '/about?fields=user(permissionId,emailAddress)',
  )
  const { user } = parse(identity, result.text)
  const bytes = new TextEncoder().encode('nianlun:drive:v1:' + user.permissionId)
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  const owner = Array.from(new Uint8Array(digest), (x) => x.toString(16).padStart(2, '0')).join('')
  const label = user.emailAddress || 'Google 账号 · ' + owner.slice(0, 8)
  return { owner, label }
}
async function payload(rows: Rows, owner: string, writer: string) {
  let text: string
  try {
    const base = exportFile(rows)
    text = await protectFile(
      base.slice(0, -1) + ',"drive":' + JSON.stringify({ version: 1, owner, writer }) + '}',
    )
  } catch {
    throw invalid()
  }
  const data = new Blob([text], { type: 'application/json' })
  if (data.size > MAX_BYTES) throw invalid()
  return data
}
async function decode(text: string, owner: string, actor: string) {
  const { drive } = parse(header, text)
  if (drive.writer !== actor || drive.owner !== owner) throw invalid()
  try {
    return (await openDocument(text)).rows
  } catch {
    throw invalid()
  }
}

// Tokens and downloaded snapshots have the lifetime of this in-memory session.
export async function openDrive(
  token: string,
  signal: AbortSignal,
  send: Request = fetch,
): Promise<Cloud & Account> {
  if (!token) throw new SyncError('expired')
  const account = await identify(token, send, signal)
  const cache = new Map<string, { tag: string; replica: Replica }>()
  const call = (s: AbortSignal, url: string, options?: RequestInit, limit?: number) =>
    request(token, send, s, url, options, limit)
  return {
    ...account,
    async read(s) {
      const current = await identify(token, send, s)
      if (current.owner !== account.owner) throw new SyncError('wrong-account')
      const descriptors = new Map<string, z.infer<typeof driveFile>>()
      const pages = new Set<string>()
      let page: string | undefined
      do {
        const query = new URLSearchParams({
          spaces: 'appDataFolder',
          q: "trashed = false and name contains 'nianlun-v'",
          fields: 'nextPageToken,incompleteSearch,files(id,name,size,version,md5Checksum)',
          pageSize: '100',
        })
        if (page) query.set('pageToken', page)
        const data = parse(listing, (await call(s, api + '/files?' + query)).text)
        if (data.incompleteSearch) throw new SyncError('network')
        for (const file of data.files) {
          if (!/^nianlun-v\d+-/.test(file.name)) continue
          if (!/^nianlun-v2-[a-f0-9]{32}\.json$/.test(file.name) || Number(file.size) > MAX_BYTES)
            throw invalid()
          descriptors.set(file.id, file)
        }
        page = data.nextPageToken
        if (page && pages.has(page)) throw invalid()
        if (page) pages.add(page)
      } while (page)
      const replicas: Replica[] = []
      for (const file of descriptors.values()) {
        const actor = file.name.slice('nianlun-v2-'.length, -5)
        const tag = file.version || file.md5Checksum || ''
        const item = cache.get(file.id)
        if (tag && item && item.tag === tag && item.replica.actor === actor) {
          replicas.push(item.replica)
          continue
        }
        const result = await call(s, api + '/files/' + file.id + '?alt=media', {}, MAX_BYTES)
        const replica = { fileId: file.id, actor, rows: await decode(result.text, account.owner, actor) }
        replicas.push(replica)
        if (tag) cache.set(file.id, { tag, replica })
      }
      for (const id of cache.keys()) if (!descriptors.has(id)) cache.delete(id)
      return replicas
    },
    async write(actor, id, rows, s) {
      if (!actorId.safeParse(actor).success || (id !== undefined && !fileId.safeParse(id).success))
        throw invalid()
      const body = await payload(rows, account.owner, actor)
      const method = id ? 'PATCH' : 'POST'
      const url = upload + (id ? '/' + id : '')
      const metadata = JSON.stringify(
        id
          ? {}
          : {
              name: 'nianlun-v2-' + actor + '.json',
              parents: ['appDataFolder'],
              mimeType: 'application/json',
            },
      )
      let result: Data
      if (body.size > 5_000_000) {
        const session = await call(s, url + '?uploadType=resumable&fields=id', {
          method,
          headers: {
            'Content-Type': 'application/json; charset=UTF-8',
            'X-Upload-Content-Type': body.type,
            'X-Upload-Content-Length': String(body.size),
          },
          body: metadata,
        })
        if (
          !session.location ||
          (!session.location.startsWith(upload + '?') && !session.location.startsWith(upload + '/'))
        )
          throw invalid()
        result = await call(s, session.location, { method: 'PUT', body })
      } else if (id) {
        result = await call(s, url + '?uploadType=media&fields=id', { method, body })
      } else {
        const boundary = 'nianlun_' + uid()
        const multi = new Blob(
          [
            '--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n',
            metadata,
            '\r\n--' + boundary + '\r\nContent-Type: application/json\r\n\r\n',
            body,
            '\r\n--' + boundary + '--\r\n',
          ],
          { type: 'multipart/related; boundary=' + boundary },
        )
        result = await call(s, url + '?uploadType=multipart&fields=id', { method, body: multi })
      }
      const saved = parse(created, result.text)
      if (id && saved.id !== id) throw invalid()
      cache.delete(saved.id)
    },
  }
}
