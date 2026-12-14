import { type Key, type Rows } from '../domain/model'
import {
  Conflict,
  type Provider,
  type Repository,
  type SealedS3,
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
  | 'unavailable'
  | 'insecure'
  | 'google-script'
  | 's3-signature'
  | 's3-clock'
  | 's3-bucket'
  | 's3-vault'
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
function binding(base: Snapshot, provider: Provider) {
  return provider === 's3' ? base.head.s3Owner : base.head.owner
}
export function ensureOwner(base: Snapshot, owner: string, provider: Provider = 'drive') {
  const bound = binding(base, provider)
  if (base.head.linked && (base.head.provider ?? 'drive') !== provider) throw new SyncError('busy')
  if (!owner || ((bound || base.head.linked) && bound !== owner)) throw new SyncError('wrong-account')
}
export async function link(
  repo: Repository,
  base: Snapshot,
  owner: string,
  provider: Provider = 'drive',
  savedS3?: SealedS3,
) {
  ensureOwner(base, owner, provider)
  if (base.head.linked && provider === 'drive') return base
  return repo.reconcile(base, [], {
    ...(provider === 's3'
      ? { s3Owner: owner, savedS3: savedS3 ?? base.head.savedS3, autoS3: !!savedS3 }
      : { owner }),
    provider,
    linked: true,
    lastSync: base.head.linked ? base.head.lastSync : null,
    syncedRevision: 0,
  })
}
export async function unlink(repo: Repository, base: Snapshot) {
  return repo.reconcile(base, [], { linked: false, autoS3: false })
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
): Promise<Review | Complete> {
  const base = await repo.driver.read()
  ensureActive(signal)
  // A different tab can switch to manual while this one is waiting for the lock.
  if (automatic && base.head.manualSync) throw new SyncError('cancelled')
  if (!base.head.linked) throw new SyncError('unlinked')
  if (
    (base.head.provider ?? 'drive') !== cloud.provider ||
    binding(base, cloud.provider) !== cloud.owner
  )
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
