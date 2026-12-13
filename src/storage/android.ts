import { registerPlugin } from '@capacitor/core'
import { newHead, validatedRows, type Head, type Driver, type Write } from './repository'

export interface NativeJournal {
  read(options: { initial: Head; recovery: boolean }): Promise<{ head: Head; rows: unknown[] }>
  commit(options: Write): Promise<{ ok: boolean }>
  saveDocument(options: { filename: string; text: string }): Promise<{ saved: boolean }>
}
export const nativeJournal = registerPlugin<NativeJournal>('NianlunJournal')
export class AndroidDriver implements Driver {
  async read() {
    const { head, rows } = await nativeJournal.read({ initial: newHead(), recovery: false })
    return { head, rows: validatedRows(rows) }
  }
  async recovery() {
    const { head, rows } = await nativeJournal.read({ initial: newHead(), recovery: true })
    return head.hasRecovery ? validatedRows(rows) : null
  }
  async commit(write: Write) {
    return (await nativeJournal.commit(write)).ok
  }
  close() {}
}
