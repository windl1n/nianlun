import { type Key, type Rows } from '../domain/model'
import {
  Conflict,
  type Provider,
  type Repository,
  type Head,
  type SealedCredentials,
  type Snapshot,
} from '../storage/repository'
import { delta, planMerge, resolveMerge, type Plan } from './merge'

export type { Provider }
export interface Account {
  readonly owner: string
  readonly label: string
}
export interface Replica {
  actor: string
  fileId: string
  rows: Rows
}
export interface Cloud {
  readonly provider: Provider
  readonly owner: string
  read(signal: AbortSignal): Promise<Replica[]>
  write(actor: string, fileId: string | undefined, rows: Rows, signal: AbortSignal): Promise<void>
}
export type Problem =
  | 'unlinked'
  | 'wrong-account'
  | 'expired'
  | 'denied'
  | 'network'
  | 'invalid'
  | 'quota'
  | 'busy'
  | 'cancelled'
  | 'configuration'
  | 'insecure'
  | 'vault'
  | 'webdav-folder'
  | 'webdav-method'
  | 'webdav-auth'
  | 'webdav-redirect'
  | 'webdav-conflict'
  | 's3-signature'
  | 's3-clock'
  | 's3-bucket'
export class SyncError extends Error {
  constructor(readonly code: Problem) {
    super(code)
  }
}
export interface Review {
  type: 'review'
  base: Snapshot
  plan: Plan
}
export interface Complete {
  type: 'done'
  snapshot: Snapshot
  uploaded: boolean
  updated: number
  renamed: string[]
}
export function binding(head: Head, provider: Provider) {
  return provider === 's3'
    ? { owner: head.s3Owner ?? head.savedS3?.owner, saved: head.savedS3, auto: head.autoS3 }
    : {
        owner: head.webdavOwner ?? head.savedWebDAV?.owner,
        saved: head.savedWebDAV,
        auto: head.autoWebDAV,
      }
}
export function ensureOwner(base: Snapshot, owner: string, provider: Provider) {
  // Only a confirmed sync binds the journal. A saved address can still be corrected.
  const bound = provider === 's3' ? base.head.s3Owner : base.head.webdavOwner
  const active = base.head.linked && base.head.provider === provider
  if (!owner || ((bound || active) && bound !== owner)) throw new SyncError('wrong-account')
}
export function saveInactive(
  repo: Repository,
  base: Snapshot,
  provider: Provider,
  saved: SealedCredentials & { owner: string },
) {
  if (base.head.linked && base.head.provider === provider) throw new SyncError('busy')
  ensureOwner(base, saved.owner, provider)
  return repo.reconcile(base, [], {
    ...(!base.head.linked && { provider }),
    ...(provider === 's3'
      ? { savedS3: saved, autoS3: false }
      : { savedWebDAV: saved, autoWebDAV: false }),
  })
}
export async function link(
  repo: Repository,
  base: Snapshot,
  owner: string,
  provider: Provider,
  saved?: SealedCredentials,
) {
  ensureOwner(base, owner, provider)
  const stored = saved ?? binding(base.head, provider).saved
  if (stored?.owner && stored.owner !== owner) throw new SyncError('wrong-account')
  return repo.reconcile(base, [], {
    ...(provider === 's3'
      ? { s3Owner: owner, savedS3: stored }
      : { webdavOwner: owner, savedWebDAV: stored }),
    autoS3: provider === 's3' && !!saved,
    autoWebDAV: provider === 'webdav' && !!saved,
    provider,
    linked: true,
    lastSync: base.head.linked && base.head.provider === provider ? base.head.lastSync : null,
    syncedRevision: 0,
  })
}
export function sameConfig(a: Head, b: Head) {
  return (
    a.epoch === b.epoch &&
    a.linked === b.linked &&
    a.provider === b.provider &&
    a.autoS3 === b.autoS3 &&
    a.autoWebDAV === b.autoWebDAV &&
    a.savedS3?.iv === b.savedS3?.iv &&
    a.savedWebDAV?.iv === b.savedWebDAV?.iv
  )
}
export async function unlink(repo: Repository, base: Snapshot, forget?: Provider) {
  const changes = {
    ...((!forget || forget === base.head.provider) && {
      linked: false,
      autoS3: false,
      autoWebDAV: false,
    }),
    ...(forget === 's3' && { savedS3: undefined, autoS3: false }),
    ...(forget === 'webdav' && { savedWebDAV: undefined, autoWebDAV: false }),
  }
  try {
    return await repo.reconcile(base, [], changes)
  } catch (error) {
    // Another tab may have finished syncing while the confirmation was open.
    if (!(error instanceof Conflict) || !sameConfig(base.head, error.latest.head)) throw error
    return repo.reconcile(error.latest, [], changes)
  }
}
export async function saveReview(repo: Repository, review: Review, decisions: Map<Key, number>) {
  const { base, plan } = review
  const { rows, renamed } = resolveMerge(plan, decisions, base.head.actor)
  const snapshot = await repo.reconcile(base, delta(base.rows, rows), {})
  return { snapshot, renamed }
}
function ensureActive(signal: AbortSignal) {
  if (signal.aborted) throw new SyncError('cancelled')
}
// One writer file per installation. A lost upload response is resolved by
// re-listing on retry. The new local revision is durable before any upload.
export async function synchronize(
  repo: Repository,
  cloud: Cloud,
  signal: AbortSignal,
  automatic = false,
  saved?: SealedCredentials,
): Promise<Review | Complete> {
  const base = await repo.driver.read()
  ensureActive(signal)
  // A different tab can switch to manual while this one is waiting for the lock.
  if (automatic && base.head.manualSync) throw new SyncError('cancelled')
  const current = binding(base.head, cloud.provider)
  if (!base.head.linked || (saved && (!current.auto || saved.iv !== current.saved?.iv)))
    throw new SyncError('unlinked')
  if (base.head.provider !== cloud.provider || current.owner !== cloud.owner)
    throw new SyncError('wrong-account')
  const replicas = await cloud.read(signal)
  ensureActive(signal)
  const plan = planMerge(
    base.rows,
    replicas.map((f) => f.rows),
  )
  if (plan.conflicts.length) return { type: 'review', base, plan }
  const { actor } = base.head
  const { rows, renamed } = resolveMerge(plan, new Map(), actor)
  const incoming = delta(base.rows, rows)
  const local = incoming.length ? await repo.reconcile(base, incoming, {}) : base
  ensureActive(signal)
  const own = replicas.find((r) => r.actor === actor)
  const upload = rows.size > 0 && (!own || delta(own.rows, rows).length > 0)
  if (upload) {
    const latest = await repo.driver.read()
    ensureActive(signal)
    if (latest.head.revision !== local.head.revision) throw new Conflict(latest)
    await cloud.write(actor, own?.fileId, rows, signal)
  }
  ensureActive(signal)
  const snapshot = await repo.reconcile(local, [], {
    lastSync: Date.now(),
    syncedRevision: local.head.revision + 1,
  })
  return { type: 'done', snapshot, uploaded: upload, updated: incoming.length, renamed }
}
