import { md, monthN, yearN } from './calendar'
import {
  defaults,
  currentRound,
  type Rows,
  type Entry,
  type Correction,
  type Combo,
  type Activity,
  type Category,
  type Scope,
} from './model'

export const num = (n: number) => Math.round(n * 100) / 100
export const fmt = (n: number) =>
  n >= 60 ? Math.floor(n / 60) + '小时' + (num(n % 60) ? num(n % 60) + '分钟' : '') : num(n) + '分钟'
export const rich = (t: number) =>
  t >= 60
    ? Math.floor(t / 60) + '<small>时</small>' + (num(t % 60) ? num(t % 60) + '<small>分</small>' : '')
    : num(t) + '<small>分钟</small>'
export function sum<T>(list: readonly T[], fn: (x: T) => number) {
  return num(list.reduce((t, r) => t + fn(r), 0))
}
export function pinnedFirst(a: Activity, b: Activity) {
  if (a.pin !== b.pin) return a.pin ? -1 : 1
  return a.pin ? (a.pinOrder ?? 0) - (b.pinOrder ?? 0) : 0
}

export const statusText = { active: '进行中', pause: '已暂停', done: '已完成' }
export const phaseIcon = { active: 'circle-dot', pause: 'circle-pause', done: 'circle-check' }
export const normalized = (s: string) => s.normalize('NFKC').trim().toLowerCase()
export function uncategorized(rows: Rows, now = Date.now()): Category {
  for (const { value } of rows.values())
    if (value?.kind === 'category' && normalized(value.name) === '未分类') return value
  // A previous default category may have been renamed or deleted.
  let id = 'uncategorized'
  for (let i = 2; rows.has(`category/${id}`); i++) id = 'uncategorized-' + i
  return { kind: 'category', id, name: '未分类', icon: 'sprout', color: 'pine', order: now }
}
export function withoutCategories(scope: Scope, removed: Map<string, string[]>): Scope | undefined {
  const cats = scope.cats.filter((id) => !removed.has(id))
  const ids = [...new Set([...scope.ids, ...scope.cats.flatMap((id) => removed.get(id) ?? [])])]
  return cats.length || ids.length ? { cats, ids } : undefined
}
function dateTerm(word: string) {
  const parts = /^(\d{4})[./-](\d{1,2})(?:[./-](\d{1,2}))?$/.exec(word)
  if (!parts) return
  return parts[1] + '-' + parts[2].padStart(2, '0') + (parts[3] ? '-' + parts[3].padStart(2, '0') : '')
}
export function matches(query: string, ...fields: string[]) {
  const haystack = normalized(fields.join(' '))
  return normalized(query)
    .split(/\s+/)
    .every((term) => haystack.includes(term))
}
type Event = Entry | Correction
const cmpId = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
export function byTime(a: Event, b: Event) {
  // Concurrent devices may record at the same millisecond under different locales.
  return cmpId(b.date, a.date) || b.ord - a.ord || cmpId(b.id, a.id) || cmpId(b.kind, a.kind)
}
function pushGroup<T>(index: Map<string, T[]>, key: string, item: T) {
  let group = index.get(key)
  if (!group) {
    group = []
    index.set(key, group)
  }
  group.push(item)
}

/** All pages read one immutable projection of a committed revision. */
export class Journal {
  readonly categories: Category[] = []
  readonly activities: Activity[] = []
  readonly combos: Combo[] = []
  readonly entries: Entry[] = []
  private entryIndex?: string[]
  readonly corrections: Correction[] = []
  readonly cats = new Map<string, Category>()
  readonly acts = new Map<string, Activity>()
  readonly byActivity = new Map<string, Entry[]>()
  readonly byDate = new Map<string, Entry[]>()
  readonly byCategory = new Map<string, Activity[]>()
  readonly positions = new Map<string, Event[]>()
  readonly last = new Map<string, Entry>()
  prefs = defaults()
  lastOrder = 0
  constructor(readonly rows: Rows) {
    for (const { value: v } of rows.values()) {
      if (!v) continue
      switch (v.kind) {
        case 'category':
          this.categories.push(v)
          this.cats.set(v.id, v)
          break
        case 'activity':
          this.activities.push(v)
          this.acts.set(v.id, v)
          break
        case 'entry':
          this.entries.push(v)
          break
        case 'correction':
          this.corrections.push(v)
          break
        case 'combo':
          this.combos.push(v)
          break
        case 'preferences':
          this.prefs = v
      }
    }
    for (const group of [this.categories, this.activities, this.combos]) {
      group.sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || cmpId(a.id, b.id))
    }
    for (const a of this.activities) pushGroup(this.byCategory, a.cat, a)
    for (const group of [this.categories, this.combos]) {
      if (new Set(group.map((v) => normalized(v.name))).size !== group.length)
        throw new Error('分类或组合名称重复，请更换名称')
    }
    if (
      this.activities.some((a) => !this.cats.has(a.cat)) ||
      this.combos.some(
        (c) => c.cats.some((id) => !this.cats.has(id)) || c.ids.some((id) => !this.acts.has(id)),
      ) ||
      this.prefs.closed.some((id) => !this.cats.has(id))
    )
      throw new Error('活动或分类引用不完整')
    this.entries.sort(byTime)
    for (const r of [...this.entries, ...this.corrections]) {
      if (!this.acts.get(r.a)?.rounds.includes(r.round)) throw new Error('记录的活动或遍数不匹配')
      this.lastOrder = Math.max(this.lastOrder, r.ord)
      if (r.kind === 'entry') {
        pushGroup(this.byActivity, r.a, r)
        if (!r.monthly) {
          pushGroup(this.byDate, r.date, r)
          if ((this.last.get(r.a)?.ord ?? -1) < r.ord) this.last.set(r.a, r)
        }
      }
      if (r.pos !== null) pushGroup(this.positions, r.a, r)
    }
    for (const events of this.positions.values()) events.sort(byTime)
  }
  activity = (id: string) => this.acts.get(id)!
  category = (id: string) => this.cats.get(id)!
  rowsFor = (a: Activity) => this.byActivity.get(a.id) ?? []
  progress = (a: Activity, round = currentRound(a), until = '9999-12-31') =>
    this.positions.get(a.id)?.find((r) => r.round === round && r.date <= until)?.pos ?? 0
  reachesTotal(a: Activity, pos: number | '', date: string, old?: Entry) {
    if (!a.unit || !a.total || pos !== a.total || a.status === 'done') return false
    const round = currentRound(a)
    if (old && old.round !== round) return false
    // A backfill must not finish a round whose latest position is still below the total.
    const latest = this.positions
      .get(a.id)
      ?.find((r) => r.round === round && !(r.kind === 'entry' && r.id === old?.id))
    return !latest || (old ? byTime({ ...old, date }, latest) < 0 : date >= latest.date)
  }
  // Historical views use the position recorded then, even after starting a new round.
  progressAt = (a: Activity, day: string, today: string) =>
    day < today
      ? (this.positions.get(a.id)?.find((r) => r.date <= day)?.pos ?? 0)
      : this.progress(a, currentRound(a), today)
  position = (a: Activity, round = currentRound(a)) =>
    a.unit ? this.progress(a, round) + (a.total ? ' / ' + a.total : '') + ' ' + a.unit : ''
  actual = (r: Entry, weighted = false) =>
    weighted && this.activity(r.a).eff ? num(r.min * r.eff) : r.min
  minutes = (rs: readonly Entry[], weighted = false) => sum(rs, (r) => this.actual(r, weighted))
  // A search spans the full journal, including month-only supplements. The
  // ordinary daily index deliberately excludes those rows.
  searchEntries(query: string) {
    const terms = normalized(query)
      .split(/\s+/)
      .map((word) => ({ word, date: dateTerm(word) }))
    // Build once per immutable journal, only when a search is actually made.
    const index = (this.entryIndex ??= this.entries.map((entry) => {
      const activity = this.activity(entry.a)
      const date =
        yearN(entry.date) + '年' + (entry.monthly ? monthN(entry.date) + '月 月度补录' : md(entry.date))
      const position = entry.pos === null ? '' : '第' + entry.pos + activity.unit
      return normalized(
        [activity.name, this.category(activity.cat).name, entry.note, entry.date, date, position].join(
          ' ',
        ),
      )
    }))
    const groups = new Map<string, Entry[]>()
    let count = 0
    let minutes = 0
    for (const [i, entry] of this.entries.entries()) {
      const text = index[i]
      if (!terms.every(({ word, date }) => text.includes(word) || (date && text.includes(date))))
        continue
      pushGroup(groups, entry.date, entry)
      count++
      minutes += entry.min
    }
    return { groups, count, minutes }
  }
  selected = (scope?: Scope) =>
    !scope
      ? this.activities
      : this.activities.filter((a) => scope.cats.includes(a.cat) || scope.ids.includes(a.id))
  defaultMinutes = (a: Activity) => {
    const step = a.step || this.prefs.step
    return Math.max(
      step,
      Math.min(
        Math.floor(1440 / step) * step,
        Math.round((this.last.get(a.id)?.min || a.last || step) / step) * step,
      ),
    )
  }
}
