import { newHead, type Driver, type Snapshot, type Write } from './repository'
import type { Rows } from '../domain/model'

/** Disposable in-memory sandbox. No file, network or personal storage access. */
export class DemoDriver implements Driver {
  private data: Snapshot
  constructor(rows: Rows) {
    this.data = { head: newHead(), rows }
  }
  async read() {
    return this.data
  }
  async recovery() {
    return null
  }
  async commit({ expected, head, updates, replace }: Write) {
    if (replace || head.linked) throw new Error('示例手记不支持恢复或同步')
    if (this.data.head.revision !== expected) return false
    const rows = new Map(this.data.rows)
    for (const row of updates) rows.set(row.key, row)
    this.data = { head, rows }
    return true
  }
  close() {}
}
