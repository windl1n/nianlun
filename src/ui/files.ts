import {
  openDocument,
  protectFile,
  IntegrityError,
  exportFile,
  MAX_BYTES,
  preview,
} from '../domain/backup'
import { nativeJournal } from '../storage/android'
import { demo, busy, failure, inform, native, open, repository, today } from './store'

export async function saveJSON(prefix: string, text: string) {
  const filename =
    prefix +
    '-' +
    today.value +
    '-' +
    new Date().toTimeString().slice(0, 8).replaceAll(':', '') +
    '.json'
  if (native) {
    const { saved } = await nativeJournal.saveDocument({ filename, text })
    if (saved) inform('备份文件已保存')
    return saved
  } else {
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 30000)
    inform('已请求下载，请在下载列表中确认文件')
    return true
  }
}

export async function download() {
  if (demo.value || busy.value) return
  busy.value = true
  failure.value = null
  try {
    const state = await repository().driver.read()
    const text = await protectFile(exportFile(state.rows))
    await saveJSON('年轮备份', text)
  } catch {
    failure.value = { message: '导出失败，请检查可用空间和文件访问权限。', retry: download }
  } finally {
    busy.value = false
  }
}
export async function chooseFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (demo.value || busy.value || !file) return
  if (file.size > MAX_BYTES) {
    failure.value = { message: '文件超过 64 MB，未导入。' }
    return
  }
  busy.value = true
  try {
    const info = await openDocument(
      new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer()),
    )
    open({ type: 'import', preview: info })
  } catch (error) {
    failure.value = {
      message:
        (error instanceof IntegrityError
          ? error.message
          : '无法读取这份备份。请检查文件是否完整、是否为受支持的年轮 JSON。') + '当前手记未改动。',
    }
  } finally {
    busy.value = false
  }
}
export async function recover() {
  if (busy.value || demo.value) return
  try {
    const rows = await repository().driver.recovery()
    if (!rows) throw new Error()
    open({ type: 'import', preview: preview(rows, '上次导入前的本机副本', '') })
  } catch {
    failure.value = { message: '无法读取导入前副本，当前手记未改动。' }
  }
}
