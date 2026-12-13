import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import { newHead, validatedRows, type Driver, type Head, type Write } from './repository'
import type { Key, Version } from '../domain/model'

interface Database extends DBSchema {
  rows: { key: Key; value: Version }
  recovery: { key: Key; value: Version }
  meta: { key: 'head'; value: Head }
}

export class IndexedDriver implements Driver {
  private constructor(private db: IDBPDatabase<Database>) {}
  static async open(name = 'nianlun-journal') {
    const db = await openDB<Database>(name, 1, {
      upgrade(database) {
        database.createObjectStore('rows', { keyPath: 'key' })
        database.createObjectStore('recovery', { keyPath: 'key' })
        database.createObjectStore('meta').put(newHead(), 'head')
      },
      blocking() {
        db.close()
      },
    })
    return new IndexedDriver(db)
  }
  async read() {
    const tx = this.db.transaction(['rows', 'meta'])
    const [head, all] = await Promise.all([
      tx.objectStore('meta').get('head'),
      tx.objectStore('rows').getAll(),
      tx.done,
    ])
    if (!head) throw new Error('无法读取手记版本')
    return { head, rows: validatedRows(all) }
  }
  async recovery() {
    const tx = this.db.transaction(['recovery', 'meta'])
    const [head, all] = await Promise.all([
      tx.objectStore('meta').get('head'),
      tx.objectStore('recovery').getAll(),
      tx.done,
    ])
    return head?.hasRecovery ? validatedRows(all) : null
  }
  async commit({ expected, head, updates, replace }: Write) {
    const stores: ('meta' | 'rows' | 'recovery')[] = replace
      ? ['meta', 'rows', 'recovery']
      : ['meta', 'rows']
    const tx = this.db.transaction(stores, 'readwrite', { durability: 'strict' })
    try {
      const meta = tx.objectStore('meta'),
        rows = tx.objectStore('rows')
      if ((await meta.get('head'))?.revision !== expected) {
        await tx.done
        return false
      }
      if (replace) {
        const recovery = tx.objectStore('recovery')
        const previous = await rows.getAll()
        await recovery.clear()
        for (const item of previous) await recovery.put(item)
        await rows.clear()
      }
      for (const item of updates) await rows.put(item)
      await meta.put(head, 'head')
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
