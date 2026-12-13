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
export const statusText = { active: '进行中', pause: '已暂停', done: '已完成' }
export const phaseIcon = { active: 'circle-dot', pause: 'circle-pause', done: 'circle-check' }
export const normalized = (s: string) => s.normalize('NFKC').trim().toLowerCase()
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
  position = (a: Activity, round = currentRound(a)) =>
    a.unit ? this.progress(a, round) + (a.total ? ' / ' + a.total : '') + ' ' + a.unit : ''
  actual = (r: Entry, weighted = false) =>
    weighted && this.activity(r.a).eff ? num(r.min * r.eff) : r.min
  minutes = (rs: readonly Entry[], weighted = false) => sum(rs, (r) => this.actual(r, weighted))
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
