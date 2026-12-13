import { registerPlugin } from '@capacitor/core'
import { newHead, validatedRows, type Head, type Driver, type Write } from './repository'

export interface NativeJournal {
  read(options: { initial: Head; recovery: boolean }): Promise<{ head: Head; rows: unknown[] }>
  commit(options: Write): Promise<{ ok: boolean }>
  saveDocument(options: { filename: string; text: string }): Promise<{ saved: boolean }>
}
export const nativeJournal = registerPlugin<NativeJournal>('NianlunJournal')
export class AndroidDriver implements Driver {
  private opening = true
  constructor(private readonly plugin: Pick<NativeJournal, 'read' | 'commit'> = nativeJournal) {}

  private async load() {
    const options = { initial: newHead(), recovery: false }
    if (!this.opening) return this.plugin.read(options)
    this.opening = false
    // During a WebView restart, a bridge response can be lost. Retry only
    // this initial read, at most once, with the same initialization identity.
    // An explicit error remains an error. A late reply never replaces state.
    let timer: ReturnType<typeof setTimeout> | undefined
    const read = async () => this.plugin.read(options)
    try {
      return await Promise.race([
        read(),
        new Promise<Awaited<ReturnType<typeof read>>>((resolve) => {
          timer = setTimeout(() => resolve(read()), 3500)
        }),
      ])
    } finally {
      clearTimeout(timer)
    }
  }
  async read() {
    const { head, rows } = await this.load()
    return { head, rows: validatedRows(rows) }
  }
  async recovery() {
    const { head, rows } = await this.plugin.read({ initial: newHead(), recovery: true })
    return head.hasRecovery ? validatedRows(rows) : null
  }
  async commit(write: Write) {
    return (await this.plugin.commit(write)).ok
  }
  close() {}
}
