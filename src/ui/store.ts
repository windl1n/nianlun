import { computed, nextTick, reactive, ref, shallowRef } from 'vue'
import { Capacitor } from '@capacitor/core'
import { Journal, withoutCategories } from '../domain/journal'
import { ymd, monday, dayInWeek, weekDays } from '../domain/calendar'
import {
  readStats,
  type Key,
  type Preferences,
  type Entry,
  type Scope,
  type Stats,
  type Category,
  type Activity,
} from '../domain/model'
import { Conflict, Repository, put, type Snapshot, type Edit } from '../storage/repository'
import { AndroidDriver } from '../storage/android'
import { IndexedDriver } from '../storage/indexed'
import { DemoDriver } from '../storage/demo'
import { examples } from '../domain/demo'
import type { Preview } from '../domain/backup'

export const native = Capacitor.isNativePlatform()
export const pages = ['home', 'activities', 'ring', 'settings'] as const
export type Page = (typeof pages)[number]
type Modal =
  | { type: 'pins' }
  | { type: 'pick'; date?: string; cat?: string }
  | { type: 'entry'; a: string; date?: string; old?: Entry }
  | { type: 'activity'; a?: Activity; cat?: string; then?: boolean; date?: string }
  | { type: 'category'; cat?: Category }
  | { type: 'detail' | 'history' | 'fix'; a: string; old?: Entry }
  | { type: 'import'; preview: Preview }
  | { type: 'credentials'; file?: File }
  | { type: 'filter'; mode: 'create' | 'apply' | 'edit'; id?: string }
  | { type: 'combo'; id: string }
export const modal = shallowRef<Modal | null>(null)
export const confirmBox = shallowRef<{
  title: string
  message: string
  button: string
  task: () => void
} | null>(null)
export const today = ref(ymd())
export const view = reactive({
  page: 'home' as Page,
  week: monday(today.value),
  focus: '',
  positionMode: 'slider' as 'slider' | 'blocks',
  rd: today.value,
  tab: 'active' as Activity['status'] | 'all',
  search: '',
  reveal: undefined as { cat: string; activity?: string } | undefined,
  query: 'all',
  custom: undefined as Scope | undefined,
  frameYear: null as number | null,
  ...readStats(),
})
export const demo = ref(false)
export const busy = ref(false)
export const fatal = ref('')
export const ready = ref(false)
export const snapshot = shallowRef<Snapshot>()
export const journal = computed(() => new Journal(snapshot.value?.rows ?? new Map()))
export const week = computed(() => {
  const db = journal.value
  const days = weekDays(view.week)
  const times = new Map<string, number[]>()
  const totals = days.map((d, i) => {
    const rows = db.byDate.get(d) ?? []
    for (const r of rows) {
      const cells = times.get(r.a) ?? Array(7).fill(0)
      cells[i] += r.min
      times.set(r.a, cells)
    }
    return db.minutes(rows)
  })
  const shown = (a: Activity) => times.has(a.id) || (a.pin && a.status === 'active')
  return { days, times, shown, totals, total: totals.reduce((a, b) => a + b) }
})
export const theme = computed(() => journal.value.prefs.theme ?? 'mist')
export const activityTab = computed(() => journal.value.prefs.activityTab ?? 'active')
export const selectedScope = computed(() =>
  view.query === 'temp' ? view.custom : journal.value.combos.find((c) => c.id === view.query),
)
type Toast = { message: string; undo?: () => void }
export const toast = shallowRef<Toast | null>(null)
export const failure = shallowRef<{
  message: string
  retry?: () => void
  conflict?: Conflict
  saveCopy?: () => void
} | null>(null)
let timeout: ReturnType<typeof setTimeout>
export function inform(message: string, undo?: () => void) {
  clearTimeout(timeout)
  toast.value = { message, undo }
  timeout = setTimeout(
    () => {
      toast.value = null
    },
    undo ? 6500 : 2700,
  )
}
let personal: Repository
let channel: BroadcastChannel | undefined
let active: Repository
export const repository = () => active
export function adopt(next: Snapshot) {
  if (view.custom?.cats.length) {
    const removed = new Map<string, string[]>()
    for (const id of view.custom.cats) {
      if (!next.rows.get(`category/${id}`)?.value)
        removed.set(
          id,
          (journal.value.byCategory.get(id) ?? []).map((a) => a.id),
        )
    }
    if (removed.size) view.custom = withoutCategories(view.custom, removed)
  }
  snapshot.value = next
  if (view.query !== 'all' && !selectedScope.value) view.query = 'all'
}
export function checkDay() {
  const now = ymd()
  const was = today.value
  if (was === now) return
  if (view.week === monday(was) && !view.focus) view.week = monday(now)
  if (view.rd === was) view.rd = now
  today.value = now
}
let refreshPending = false
export async function refresh() {
  checkDay()
  if (!ready.value || demo.value) return
  if (modal.value || confirmBox.value || busy.value) {
    refreshPending = true
    return
  }
  refreshPending = false
  try {
    const next = await personal.driver.read()
    if (demo.value || busy.value || modal.value || confirmBox.value) {
      refreshPending = true
      return
    }
    if (next.head.revision > snapshot.value!.head.revision) {
      const replaced = next.head.epoch !== snapshot.value!.head.epoch
      adopt(next)
      if (replaced) resetView()
    }
  } catch {
    failure.value = { message: '无法刷新本地手记，当前内容可能已过期。', retry: refresh }
  }
}
export async function initialize() {
  try {
    const driver = native ? new AndroidDriver() : await IndexedDriver.open()
    personal = active = new Repository(driver, (revision) => channel?.postMessage(revision))
    adopt(await driver.read())
    if (!native && typeof BroadcastChannel !== 'undefined') {
      channel = new BroadcastChannel('nianlun:committed')
      channel.onmessage = (e) => {
        if (e.data > snapshot.value!.head.revision) void refresh()
      }
    }
    ready.value = true
    followHash()
    window.addEventListener('focus', refresh)
    window.addEventListener('pageshow', refresh)
    window.addEventListener('hashchange', () => {
      if (!busy.value) followHash()
    })
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) void refresh()
    })
    setInterval(checkDay, 15000)
  } catch {
    fatal.value =
      '暂时无法打开本地手记。请检查设备存储空间或浏览器的站点数据权限，然后重试。请勿清除数据或卸载应用。'
  }
}
function followHash() {
  const section = location.hash.match(/^#\/settings\/(sync|backup)$/)?.[1]
  if (section === 'sync' || section === 'backup') {
    navigate('settings', false)
    void nextTick(() => jumpSettings(section, false))
  } else navigate(pages.find((p) => location.hash === '#/' + p) ?? 'home', false)
}
export function jumpSettings(section: 'sync' | 'backup', writeHash = true) {
  const target = document.getElementById('nl-' + section)
  if (!target || demo.value) return
  if (writeHash) history.replaceState(null, '', '#/settings/' + section)
  target.focus({ preventScroll: true })
  target.scrollIntoView({ block: 'start' })
}
function resetView() {
  Object.assign(view, {
    week: monday(today.value),
    focus: '',
    rd: today.value,
    query: 'all',
    custom: undefined,
    search: '',
    reveal: undefined,
    tab: activityTab.value,
  })
  usePreferences()
}
export async function switchDemo(show: boolean) {
  if (busy.value) return
  busy.value = true
  try {
    // A previous tab must still open the demo when an update has replaced the offline cache.
    const next = show ? new Repository(new DemoDriver(examples(today.value))) : personal
    const data = await next.driver.read()
    active = next
    demo.value = show
    adopt(data)
    resetView()
    navigate('home')
    inform(show ? '示例修改仅本次有效' : '已返回我的手记')
  } catch {
    failure.value = { message: '无法切换手记，原数据保持不变', retry: () => switchDemo(show) }
  } finally {
    busy.value = false
  }
}
export function open(next: Modal) {
  checkDay()
  failure.value = null
  toast.value = null
  modal.value = next
}
export function close() {
  if (busy.value) return
  if (confirmBox.value) confirmBox.value = null
  else modal.value = null
  failure.value = null
  if (refreshPending) void refresh()
}
export function ask(title: string, message: string, button: string, task: () => void) {
  failure.value = null
  confirmBox.value = { title, message, button, task }
}
export function usePreferences(mode?: Stats['mode']) {
  const prefs = journal.value.prefs.stats
  Object.assign(view, prefs, { mode: mode ?? prefs.mode, frameYear: null })
}
export function navigate(page: Page, writeHash = true, mode?: Stats['mode']) {
  checkDay()
  if (view.page === page && page === 'home') {
    view.week = monday(today.value)
    view.focus = ''
  }
  if (page === 'activities') {
    view.tab = activityTab.value
    view.search = ''
  }
  if (page === 'ring') usePreferences(mode)
  view.page = page
  toast.value = null
  failure.value = null
  modal.value = null
  confirmBox.value = null
  if (writeHash) history.replaceState(null, '', '#/' + page)
  document.querySelector('.nl-app')?.scrollTo(0, 0)
}
export function quick(date?: string, cat?: string) {
  checkDay()
  if (!date && view.page === 'home') {
    // Leave the default date implicit so an open draft can still follow midnight.
    if (view.focus) date = view.focus
    else if (view.week !== monday(today.value)) date = dayInWeek(view.week, today.value)
  }
  const active = journal.value.activities.filter((a) => a.status === 'active' && (!cat || a.cat === cat))
  if (!active.length) open({ type: 'activity', cat, then: true, date })
  else open({ type: 'pick', date, cat })
}
type Options = {
  message?: string
  undo?: boolean
  guards?: Key[]
  done?: () => void
  base?: Snapshot
  saveCopy?: () => void
}
export async function save(edits: Edit[], options: Options = {}) {
  if (busy.value) return
  const base = options.base ?? snapshot.value!
  const repo = active
  busy.value = true
  failure.value = null
  toast.value = null
  let result: Awaited<ReturnType<Repository['edit']>>
  try {
    result = await repo.edit(base, edits, options.guards)
  } catch (error) {
    if (error instanceof Conflict) {
      const sameJournal = error.latest.head.epoch === base.head.epoch
      const changed = error.key && error.latest.rows.get(error.key)?.value
      const incoming =
        changed && changed.kind === 'entry'
          ? '另一处已保存 ' + changed.date + ' · ' + changed.min + ' 分钟 ' + changed.note
          : ''
      failure.value = {
        message: error.message + ' ' + incoming,
        conflict: error,
        saveCopy: sameJournal && error.key?.startsWith('entry/') ? options.saveCopy : undefined,
      }
    } else {
      const issue = error instanceof Error && /^(分类或组合|活动或分类|记录的活动)/.test(error.message)
      failure.value = {
        message: issue
          ? String((error as Error).message)
          : '未能保存，请检查可用空间后重试。' + (modal.value ? '填写内容已保留。' : ''),
        retry: issue ? undefined : () => save(edits, { ...options, base }),
      }
    }
    return
  } finally {
    busy.value = false
  }
  adopt(result.snapshot)
  confirmBox.value = null
  options.done?.()
  if (options.message)
    inform(
      options.message,
      options.undo ? () => save(result.undo, { base: result.snapshot, message: '已撤销' }) : undefined,
    )
  if (refreshPending) void refresh()
}
export function updatePrefs(fields: Partial<Preferences>, message?: string, undo = false) {
  return save([put({ ...journal.value.prefs, ...fields })], { message, undo })
}
export function discardConflict() {
  const current = failure.value?.conflict?.latest
  if (current) adopt(current)
  failure.value = null
  modal.value = null
  confirmBox.value = null
  void refresh()
}
export async function restore(preview: Preview, base: Snapshot) {
  if (busy.value || demo.value) return
  busy.value = true
  failure.value = null
  try {
    adopt(await personal.replace(base, preview.rows))
    resetView()
    modal.value = null
    inform('已恢复手记，导入前的副本可在设置中找回')
  } catch (err) {
    failure.value =
      err instanceof Conflict
        ? { message: '预览后手记已有变化，请重新选择文件。', conflict: err }
        : { message: '恢复失败，当前手记未替换。请检查可用空间。', retry: () => restore(preview, base) }
  } finally {
    busy.value = false
  }
}
