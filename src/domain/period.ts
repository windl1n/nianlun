import { daysIn, monday, parseDay, plus, stamp } from './calendar'
import { Journal, num } from './journal'
import type { Entry } from './model'

export function ratioText(value: number, full: number) {
  const p = full > 0 ? (value / full) * 100 : 0
  return p > 0 && p < 0.01 ? '<0.01%' : p.toFixed(2) + '%'
}

export function partsFor(db: Journal, rows: Entry[], eff: boolean) {
  const by = new Map<string, { value: number; raw: number; adjusted: number }>()
  for (const r of rows) {
    const key = db.activity(r.a).cat
    const item = by.get(key) ?? { value: 0, raw: 0, adjusted: 0 }
    item.adjusted = num(item.adjusted + db.actual(r, true))
    item.raw += r.min
    item.value = eff ? item.adjusted : item.raw
    by.set(key, item)
  }
  return db.categories
    .filter((c) => by.has(c.id))
    .map((c) => ({ cat: c.name, icon: c.icon, color: c.color, ...by.get(c.id)! }))
}
export function binsFor(
  db: Journal,
  rows: Entry[],
  year: number,
  month: number,
  eff: boolean,
  today: string,
) {
  const n = month ? daysIn(year, month) : 12
  const groups = new Map<string, Entry[]>()
  const size = month ? 10 : 7
  for (const row of rows) {
    if (month && row.monthly) continue
    const key = row.date.slice(0, size)
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)!.push(row)
  }
  return Array.from({ length: n }, (_, i) => {
    const key = stamp(year, month || i + 1, month ? i + 1 : 1).slice(0, size)
    const entries = groups.get(key) ?? []
    const full = month ? 1440 : daysIn(year, i + 1) * 1440
    const raw = db.minutes(entries),
      adjusted = db.minutes(entries, true)
    return {
      key,
      i,
      entries,
      full,
      raw,
      adjusted,
      value: eff ? adjusted : raw,
      parts: partsFor(db, entries, eff),
      current: today.startsWith(key),
      future: key > today.slice(0, size),
    }
  })
}
export function weeksInYear(db: Journal, rows: Entry[], year: number, eff: boolean, today: string) {
  const first = stamp(year, 1),
    last = stamp(year, 12, 31)
  const out: (ReturnType<typeof binsFor>[number] & { end: string })[] = []
  for (let start = monday(first); start <= last; start = plus(start, 7)) {
    const key = start < first ? first : start,
      until = plus(start, 6),
      end = until > last ? last : until
    const entries = rows.filter((r) => !r.monthly && r.date >= key && r.date <= end)
    const days = Math.round((+parseDay(end) - +parseDay(key)) / 86400000) + 1
    const raw = db.minutes(entries),
      adjusted = db.minutes(entries, true)
    out.push({
      key,
      end,
      i: out.length,
      full: 1440 * days,
      entries,
      raw,
      adjusted,
      value: eff ? adjusted : raw,
      parts: partsFor(db, entries, eff),
      current: today >= key && today <= end,
      future: key > today,
    })
  }
  return out
}
type Value = { raw: number; adjusted: number }
const peak = (bins: Value[]) => Math.max(0, ...bins.map((b) => Math.max(b.raw, b.adjusted)))
export function stepForBlocks(bins: Value[], unit: number) {
  return Math.max(1, Math.ceil(peak(bins) / (unit * 12))) * unit
}
export function scaleTop(bins: Value[], month: boolean) {
  const p = peak(bins)
  const unit = month
    ? p <= 60
      ? 10
      : p <= 180
        ? 15
        : p <= 420
          ? 30
          : 60
    : p <= 300
      ? 30
      : p <= 1200
        ? 60
        : p <= 3000
          ? 120
          : 300
  return Math.max(unit, Math.ceil(p / unit) * unit)
}
