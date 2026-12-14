import { sha256 } from '../domain/hash'
import { z } from '../domain/schema'
import { MAX_BYTES } from '../domain/backup'
import { uid } from '../domain/model'
import { request, type Request } from './http'
import { decode, payload, replicaName, replicaWriter } from './replica'
import { SyncError, type Account, type Cloud, type Problem, type Replica } from './service'

export const driveScope = 'https://www.googleapis.com/auth/drive.appdata'
const origin = 'https://www.googleapis.com'
const api = origin + '/drive/v3'
const upload = origin + '/upload/drive/v3/files'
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
const created = z.object({ id: fileId })
const invalid = () => new SyncError('invalid')

function parse<T>(schema: z.ZodType<T>, text: string): T {
  try {
    return schema.parse(JSON.parse(text))
  } catch {
    throw invalid()
  }
}

function driveProblem(status: number, text: string): Problem {
  if (status === 401) return 'expired'
  if (status === 403) {
    if (/rateLimitExceeded|userRateLimitExceeded/i.test(text)) return 'network'
    if (/storageQuotaExceeded/i.test(text)) return 'quota'
    if (/accessNotConfigured|SERVICE_DISABLED/i.test(text)) return 'configuration'
    return 'denied'
  }
  if ([404, 408, 409, 429].includes(status) || status >= 500) return 'network'
  return 'invalid'
}

function driveRequest(
  token: string,
  send: Request,
  signal: AbortSignal,
  url: string,
  init: RequestInit = {},
  limit?: number,
) {
  const headers = new Headers(init.headers)
  headers.set('Authorization', 'Bearer ' + token)
  return request(send, origin, signal, url, { ...init, headers }, driveProblem, limit)
}

async function identify(token: string, send: Request, signal: AbortSignal): Promise<Account> {
  const result = await driveRequest(
    token,
    send,
    signal,
    api + '/about?fields=user(permissionId,emailAddress)',
  )
  const { user } = parse(identity, result.text)
  const owner = await sha256('nianlun:drive:v1:' + user.permissionId)
  const label = user.emailAddress || 'Google 账号 · ' + owner.slice(0, 8)
  return { owner, label }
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
    driveRequest(token, send, s, url, options, limit)
  return {
    provider: 'drive',
    ...account,
    async read(s) {
      const current = await identify(token, send, s)
      if (current.owner !== account.owner) throw new SyncError('wrong-account')
      const descriptors = new Map<string, z.infer<typeof driveFile> & { actor: string }>()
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
          const actor = replicaWriter(file.name, Number(file.size))
          if (actor) descriptors.set(file.id, { ...file, actor })
        }
        page = data.nextPageToken
        if (page && pages.has(page)) throw invalid()
        if (page) pages.add(page)
      } while (page)
      const replicas: Replica[] = []
      for (const file of descriptors.values()) {
        const { actor } = file
        const tag = file.version || file.md5Checksum || ''
        const item = cache.get(file.id)
        if (tag && item && item.tag === tag && item.replica.actor === actor) {
          replicas.push(item.replica)
          continue
        }
        const result = await call(s, api + '/files/' + file.id + '?alt=media', {}, MAX_BYTES)
        const replica = {
          fileId: file.id,
          actor,
          rows: await decode('drive', result.text, account.owner, actor),
        }
        replicas.push(replica)
        if (tag) cache.set(file.id, { tag, replica })
      }
      for (const id of cache.keys()) if (!descriptors.has(id)) cache.delete(id)
      return replicas
    },
    async write(actor, id, rows, s) {
      if (id !== undefined && !fileId.safeParse(id).success) throw invalid()
      const body = await payload('drive', rows, account.owner, actor)
      const method = id ? 'PATCH' : 'POST'
      const url = upload + (id ? '/' + id : '')
      const metadata = JSON.stringify(
        id
          ? {}
          : {
              name: replicaName(actor),
              parents: ['appDataFolder'],
              mimeType: 'application/json',
            },
      )
      let result: { text: string }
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
        const location = session.headers.get('Location')
        if (!location || (!location.startsWith(upload + '?') && !location.startsWith(upload + '/')))
          throw invalid()
        result = await call(s, location, { method: 'PUT', body })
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
