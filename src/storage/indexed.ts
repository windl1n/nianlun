import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import { newHead, validatedRows, type Driver, type Head, type Write } from './repository'
import type { Key, Version } from '../domain/model'

// Version 1 stores one entity per IDB request. Version 2 groups them by
// stable key so a multi-year restore or a first sync needs at most 64 puts.
// Vector clocks, IDs and exported documents remain per entity on both ends.
type BucketId = `#${number}`
interface Bucket {
  key: BucketId
  items: Version[]
}
type Stored = Version | Bucket
// Absent counts identify the original row format. Current and recovery data
// can migrate independently. Storage details never enter the portable head.
type StoredHead = Head & { rowCount?: number; recoveryCount?: number }
interface Database extends DBSchema {
  rows: { key: Key | BucketId; value: Stored }
  recovery: { key: Key | BucketId; value: Stored }
  meta: { key: 'head'; value: StoredHead }
}
function bucketId(key: Key): BucketId {
  let hash = 2166136261
  for (let i = 0; i < key.length; i++) hash = Math.imul(hash ^ key.charCodeAt(i), 16777619)
  return `#${hash >>> 26}`
}
function group(items: Iterable<Version>) {
  const groups = new Map<BucketId, Version[]>()
  for (const item of items) {
    const key = bucketId(item.key)
    const list = groups.get(key)
    if (list) list.push(item)
    else groups.set(key, [item])
  }
  return groups
}
function unpack(record: Stored): Version[] {
  if (
    !('items' in record) ||
    !Array.isArray(record.items) ||
    !record.items.length ||
    record.items.some((v) => typeof v.key !== 'string' || bucketId(v.key) !== record.key)
  )
    throw new Error('本机手记分组不完整')
  return record.items
}
function decode(all: Stored[], count: number | undefined) {
  if (count === undefined) return validatedRows(all)
  const versions = all.flatMap(unpack)
  if (versions.length !== count) throw new Error('手记条数与保存记录不符')
  // Preserve v1's IndexedDB string-key ordering, including after bulk import.
  versions.sort((a, b) => (a.key < b.key ? -1 : a.key === b.key ? 0 : 1))
  return validatedRows(versions)
}

export class IndexedDriver implements Driver {
  private constructor(private db: IDBPDatabase<Database>) {}
  static async open(name = 'nianlun-journal') {
    const db = await openDB<Database>(name, 2, {
      upgrade(database, from) {
        // Existing stores stay intact. Convert on the first successful write
        // in the same transaction as the edit. Old writers cannot open v2.
        if (from !== 0) return
        database.createObjectStore('rows', { keyPath: 'key' })
        database.createObjectStore('recovery', { keyPath: 'key' })
        database.createObjectStore('meta').put({ ...newHead(), rowCount: 0 }, 'head')
      },
      blocking() {
        db.close()
      },
    })
    return new IndexedDriver(db)
  }
  async read() {
    const tx = this.db.transaction(['rows', 'meta'])
    const [stored, all] = await Promise.all([
      tx.objectStore('meta').get('head'),
      tx.objectStore('rows').getAll(),
      tx.done,
    ])
    if (!stored) throw new Error('无法读取手记版本')
    const { rowCount, recoveryCount: _, ...head } = stored
    return { head, rows: decode(all, rowCount) }
  }
  async recovery() {
    const tx = this.db.transaction(['recovery', 'meta'])
    const [head, all] = await Promise.all([
      tx.objectStore('meta').get('head'),
      tx.objectStore('recovery').getAll(),
      tx.done,
    ])
    return head?.hasRecovery ? decode(all, head.recoveryCount) : null
  }
  async commit({ expected, head, updates, replace }: Write) {
    const stores: ('meta' | 'rows' | 'recovery')[] = replace
      ? ['meta', 'rows', 'recovery']
      : ['meta', 'rows']
    const tx = this.db.transaction(stores, 'readwrite', { durability: 'strict' })
    try {
      const meta = tx.objectStore('meta'),
        rows = tx.objectStore('rows')
      const previous = await meta.get('head')
      if (previous?.revision !== expected) {
        await tx.done
        return false
      }
      let { rowCount, recoveryCount } = previous
      if (replace || rowCount === undefined) {
        const existing = decode(await rows.getAll(), rowCount)
        if (replace) {
          const recovery = tx.objectStore('recovery')
          await recovery.clear()
          for (const [key, items] of group(existing.values())) await recovery.put({ key, items })
          recoveryCount = existing.size
          existing.clear()
        }
        for (const item of updates) existing.set(item.key, item)
        await rows.clear()
        for (const [key, items] of group(existing.values())) await rows.put({ key, items })
        rowCount = existing.size
      } else {
        // Update just the affected buckets. A hash collision only shares a
        // bucket. Each element keeps its full, independently versioned key.
        for (const [key, edits] of group(updates)) {
          const stored = await rows.get(key)
          const merged = new Map(stored ? unpack(stored).map((v) => [v.key, v]) : [])
          for (const item of edits) {
            if (!merged.has(item.key)) rowCount++
            merged.set(item.key, item)
          }
          await rows.put({ key, items: [...merged.values()] })
        }
      }
      await meta.put({ ...head, rowCount, recoveryCount }, 'head')
      await tx.done
      return true
    } catch (err) {
      try {
        tx.abort()
      } catch {
        /* already aborted */
      }
      await tx.done.catch(() => {})
      throw err
    }
  }
  close() {
    this.db.close()
  }
}
