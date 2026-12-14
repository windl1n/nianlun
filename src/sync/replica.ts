import { z } from '../domain/schema'
import { MAX_BYTES, openDocument, protectFile, exportFile } from '../domain/backup'
import type { Rows } from '../domain/model'
import { SyncError, type Provider } from './service'

const actorId = z.string().regex(/^[0-9a-f]{32}$/)
const identity = z.object({
  version: z.literal(1),
  writer: actorId,
  owner: z.string().regex(/^[0-9a-f]{64}$/),
})
const header = z.object({
  application: z.literal('nianlun'),
  format: z.literal(2),
  drive: identity.optional(),
  s3: identity.optional(),
})

export function replicaName(actor: string) {
  if (!actorId.safeParse(actor).success) throw new SyncError('invalid')
  return 'nianlun-v2-' + actor + '.json'
}
export function replicaWriter(name: string, size: number) {
  if (!/^nianlun-v\d+-/.test(name)) return
  const actor = /^nianlun-v2-([a-f0-9]{32})\.json$/.exec(name)?.[1]
  if (!actor || size > MAX_BYTES) throw new SyncError('invalid')
  return actor
}

export async function payload(provider: Provider, rows: Rows, owner: string, writer: string) {
  try {
    const base = exportFile(rows)
    const meta = identity.parse({ version: 1, owner, writer })
    const text = await protectFile(
      base.slice(0, -1) + ',"' + provider + '":' + JSON.stringify(meta) + '}',
    )
    const data = new Blob([text], { type: 'application/json' })
    if (data.size > MAX_BYTES) throw new SyncError('invalid')
    return data
  } catch {
    throw new SyncError('invalid')
  }
}

export async function decode(provider: Provider, text: string, owner: string, actor: string) {
  try {
    const meta = header.parse(JSON.parse(text))[provider]
    if (!meta || meta.writer !== actor || meta.owner !== owner) throw new SyncError('invalid')
    const { rows, checked } = await openDocument(text)
    // Old Drive replicas predate checksums. S3 has always required one.
    if (provider === 's3' && !checked) throw new SyncError('invalid')
    return rows
  } catch {
    throw new SyncError('invalid')
  }
}
