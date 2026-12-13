import { type Key, type Rows } from '../domain/model'
import { Conflict, type Repository, type Snapshot } from '../storage/repository'
import { delta, planMerge, resolveMerge, type Plan } from './merge'

export interface Replica {
  actor: string
  fileId: string
  rows: Rows
}
export interface Cloud {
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
export function ensureOwner(base: Snapshot, owner: string) {
  if (!owner || (base.head.owner && base.head.owner !== owner)) throw new SyncError('wrong-account')
}
export async function link(repo: Repository, base: Snapshot, owner: string) {
  ensureOwner(base, owner)
  if (base.head.linked) return base
  return repo.reconcile(base, [], { owner, linked: true })
}
export async function unlink(repo: Repository, base: Snapshot) {
  return repo.reconcile(base, [], { linked: false })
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
): Promise<Review | Complete> {
  const base = await repo.driver.read()
  ensureActive(signal)
  if (!base.head.linked) throw new SyncError('unlinked')
  if (base.head.owner !== cloud.owner) throw new SyncError('wrong-account')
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
