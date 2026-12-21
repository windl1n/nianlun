import { Journal, uncategorized, withoutCategories } from '../domain/journal'
import {
  bodySchema,
  keyOf,
  uid,
  versionSchema,
  rowMap,
  type Rows,
  type Key,
  type Body,
  type Category,
  type Version,
} from '../domain/model'

/** Local metadata never leaves the device. The actor is new on restore, including
 * when two devices import the same file while both are offline. */
export type Provider = 's3' | 'webdav'
export interface SealedCredentials {
  // A saved credential may precede the first confirmed journal binding.
  owner?: string
  iv: string
  ciphertext: string
}
export interface Head {
  actor: string
  epoch: string
  revision: number
  hasRecovery: boolean
  // One active provider. Preserve each confirmed location and its encrypted
  // credentials independently across disconnects and journal imports.
  s3Owner?: string
  savedS3?: SealedCredentials
  autoS3?: boolean
  webdavOwner?: string
  savedWebDAV?: SealedCredentials
  autoWebDAV?: boolean
  manualSync?: boolean
  provider?: Provider
  linked: boolean
  lastSync: number | null
  syncedRevision?: number
}
export function newHead(): Head {
  return {
    actor: uid(),
    epoch: uid(),
    revision: 0,
    hasRecovery: false,
    linked: false,
    lastSync: null,
  }
}
export interface Snapshot {
  head: Head
  rows: Rows
}
export interface Write {
  expected: number
  head: Head
  updates: Version[]
  replace: boolean
}
/** A driver must save the pre-import checkpoint, changes and metadata atomically. */
export interface Driver {
  read(): Promise<Snapshot>
  commit(write: Write): Promise<boolean>
  recovery(): Promise<Rows | null>
  close(): void
}
export function validatedRows(data: unknown[]): Rows {
  const rows = rowMap(data.map((v) => versionSchema.parse(v)))
  new Journal(rows)
  return rows
}
export type Edit = { key: Key; value: Body | null }
export const put = (value: Body): Edit => ({ key: keyOf(value), value })
export const remove = (value: Body): Edit => ({ key: keyOf(value), value: null })

// Apply the same reference changes to a local deletion and to late edits from another device.
export function detachCategories(rows: Rows, removed: Map<string, string[]>, destination?: Category) {
  const edits: Edit[] = []
  let target: Category | undefined
  for (const { value } of rows.values()) {
    if (value?.kind === 'activity' && removed.has(value.cat)) {
      if (!target) {
        target = destination ?? uncategorized(rows)
        if (!rows.has(keyOf(target))) edits.push(put(target))
      }
      edits.push(put({ ...value, cat: target.id }))
    } else if (value?.kind === 'combo' && value.cats.some((id) => removed.has(id))) {
      const scope = withoutCategories(value, removed)
      edits.push(scope ? put({ ...value, ...scope }) : remove(value))
    } else if (value?.kind === 'preferences' && value.closed.some((id) => removed.has(id))) {
      edits.push(put({ ...value, closed: value.closed.filter((id) => !removed.has(id)) }))
    }
  }
  return { edits, target }
}

export class Conflict extends Error {
  constructor(
    readonly latest: Snapshot,
    readonly key?: Key,
  ) {
    super(key ? '另一处已修改这项内容，草稿仍在。请核对后再保存。' : '手记已经变化，请重新核对。')
  }
}
export function sameClock(a: Version | undefined, b: Version | undefined) {
  if (a === b) return true
  if (!a || !b) return false
  return (
    Object.keys(a.clock).length === Object.keys(b.clock).length &&
    Object.entries(a.clock).every(([key, n]) => b.clock[key] === n)
  )
}
export class Repository {
  constructor(
    readonly driver: Driver,
    readonly notify: (revision: number) => void = () => {},
  ) {}
  async edit(base: Snapshot, edits: Edit[], guards: Key[] = []) {
    // Check only touched entities. A simultaneous append to the same activity
    // is independent of this write. An import invalidates every open form.
    let current = base
    if (!edits.length || new Set(edits.map((e) => e.key)).size !== edits.length)
      throw new Error('无效的修改')
    for (let tries = 0; tries < 8; tries++) {
      if (current.head.epoch !== base.head.epoch) throw new Conflict(current)
      for (const key of [...guards, ...edits.map((e) => e.key)]) {
        if (!sameClock(current.rows.get(key), base.rows.get(key))) throw new Conflict(current, key)
      }
      const { actor } = current.head
      const undo: Edit[] = []
      const updates: Version[] = edits.map(({ key, value }) => {
        const previous = current.rows.get(key)
        undo.push({ key, value: previous?.value ?? null })
        const clock = { ...previous?.clock }
        clock[actor] = (clock[actor] ?? 0) + 1
        const parsed = value === null ? null : bodySchema.parse(value)
        if (parsed && keyOf(parsed) !== key) throw new Error('标识不匹配')
        return { key, clock, changedAt: Date.now(), value: parsed }
      })
      const next = await this.write(current, updates)
      if (next) return { snapshot: next, undo }
      current = await this.driver.read()
    }
    throw new Conflict(current)
  }

  async replace(base: Snapshot, rows: Rows) {
    const next = await this.write(
      base,
      [...rows.values()],
      {
        ...newHead(),
        hasRecovery: true,
        s3Owner: base.head.s3Owner,
        savedS3: base.head.savedS3,
        autoS3: false,
        webdavOwner: base.head.webdavOwner,
        savedWebDAV: base.head.savedWebDAV,
        autoWebDAV: false,
        manualSync: base.head.manualSync,
        provider: base.head.provider,
        syncedRevision: 0,
      },
      true,
    )
    if (!next) throw new Conflict(await this.driver.read())
    return next
  }

  async reconcile(
    base: Snapshot,
    updates: Version[],
    metadata: Partial<
      Pick<
        Head,
        | 's3Owner'
        | 'savedS3'
        | 'autoS3'
        | 'webdavOwner'
        | 'savedWebDAV'
        | 'autoWebDAV'
        | 'manualSync'
        | 'provider'
        | 'linked'
        | 'lastSync'
        | 'syncedRevision'
      >
    >,
  ) {
    // Saving a local preference or a spare credential doesn't change the journal.
    const { revision, syncedRevision } = base.head
    const next = await this.write(base, updates, {
      ...(!updates.length && revision === syncedRevision && { syncedRevision: revision + 1 }),
      ...metadata,
    })
    if (!next) throw new Conflict(await this.driver.read())
    return next
  }

  private async write(
    current: Snapshot,
    updates: Version[],
    fields: Partial<Head> = {},
    replace = false,
  ): Promise<Snapshot | null> {
    const expected = current.head.revision
    const head = { ...current.head, ...fields, revision: expected + 1 }
    const rows: Rows = replace ? new Map() : new Map(current.rows)
    for (const v of updates) rows.set(v.key, v)
    new Journal(rows)
    const saved = await this.driver.commit({ expected, head, updates, replace })
    if (!saved) return null
    // Notification is best effort. A channel failure must never turn a
    // successful database commit into a retry.
    try {
      this.notify(head.revision)
    } catch {
      /* reload on focus */
    }
    return { head, rows }
  }
}
