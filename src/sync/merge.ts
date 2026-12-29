import { Journal, normalized, uncategorized } from '../domain/journal'
import {
  activitySchema,
  type Body,
  type Key,
  type Rows,
  type Version,
  versionSchema,
} from '../domain/model'
import { detachCategories, sameClock } from '../storage/repository'

type Clock = Version['clock']
export interface Choice {
  row: Version
  local: boolean
}
export interface Collision {
  key: Key
  options: Choice[]
}
export interface Plan {
  rows: Rows
  conflicts: Collision[]
  members: Map<string, Set<string>>
}
export interface Merged {
  rows: Rows
  renamed: string[]
}

// Causality comes from the per-entity vector. The wall clock is for display only.
export function dominates(a: Clock, b: Clock) {
  return (
    Object.keys(b).every((k) => (a[k] ?? 0) >= b[k]) && Object.keys(a).some((k) => a[k] > (b[k] ?? 0))
  )
}
function join(versions: Version[]) {
  const result: Clock = {}
  for (const { clock } of versions) {
    for (const [key, n] of Object.entries(clock)) result[key] = Math.max(n, result[key] ?? 0)
  }
  return result
}
function changed(rows: Version[], value: Body | null, actor: string, now: number) {
  const clock = join(rows)
  clock[actor] = (clock[actor] ?? 0) + 1
  return versionSchema.parse({ key: rows[0].key, clock, value, changedAt: now })
}
// Values have a fixed property order after schema validation at the storage boundary.
function bodyKey(v: Version) {
  return JSON.stringify(v.value)
}
// The first uncategorized activity creates the same parent on every installation.
// Its creation order is local metadata. Merging it must not hide a real rename.
function contentKey({ value }: Version) {
  switch (value?.kind) {
    case 'category':
    case 'activity':
      return JSON.stringify({ ...value, order: undefined })
    case 'combo':
      return JSON.stringify({
        ...value,
        order: undefined,
        ids: [...value.ids].sort(),
        cats: [...value.cats].sort(),
      })
    case 'preferences':
      return JSON.stringify({ ...value, closed: [...value.closed].sort() })
    default:
      return JSON.stringify(value)
  }
}
function creationOrder(v: Version) {
  return v.value && 'order' in v.value ? (v.value.order ?? 0) : 0
}
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

// Older clients strip pinOrder even when returning an unchanged activity.
function restorePinOrder(row: Version, states: Rows[]): Version {
  const { value } = row
  if (value?.kind !== 'activity' || !value.pin || value.pinOrder !== undefined) return row
  const known = states.flatMap((state) => {
    const prior = state.get(row.key)
    if (prior?.value?.kind !== 'activity' || (prior.value.pin && prior.value.pinOrder === undefined))
      return []
    if (!sameClock(row, prior) && !dominates(row.clock, prior.clock)) return []
    return [{ clock: prior.clock, order: prior.value.pin ? prior.value.pinOrder : undefined }]
  })
  const latest = known.filter((a) => !known.some((b) => dominates(b.clock, a.clock)))
  const pinOrder = latest[0]?.order
  if (pinOrder === undefined || latest.some((a) => a.order !== pinOrder)) return row
  return { ...row, value: activitySchema.parse({ ...value, pinOrder }) }
}

export function planMerge(local: Rows, cloud: Rows[]): Plan {
  const groups = new Map<Key, Version[]>()
  const members = new Map<string, Set<string>>()
  const states = [local, ...cloud]
  for (const state of states) {
    for (const [key, v] of state) {
      // An offline combination can still select a category another device has removed.
      if (v.value?.kind === 'activity') {
        const { cat, id } = v.value
        if (!members.has(cat)) members.set(cat, new Set())
        members.get(cat)!.add(id)
      }
      const current = groups.get(key) ?? []
      if (current.some((x) => dominates(x.clock, v.clock))) continue
      groups.set(key, [...current.filter((x) => !dominates(v.clock, x.clock)), v])
    }
  }
  const rows: Rows = new Map(),
    conflicts: Collision[] = []
  for (const key of Array.from(groups.keys()).sort()) {
    const versions = groups.get(key)!
    const byBody = new Map<string, Version[]>()
    for (const version of versions) {
      const v = restorePinOrder(version, states)
      const text = contentKey(v)
      const same = byBody.get(text) ?? []
      same.push(v)
      byBody.set(text, same)
    }
    const options: Choice[] = Array.from(byBody, ([, group]) => {
      // Choose an actual variant deterministically, including its presentation order.
      group.sort((a, b) => creationOrder(a) - creationOrder(b) || cmp(bodyKey(a), bodyKey(b)))
      const row =
        group.length === 1
          ? group[0]
          : { ...group[0], clock: join(group), changedAt: Math.max(...group.map((v) => v.changedAt)) }
      return { row, local: group.some((x) => x.clock === local.get(key)?.clock) }
    })
    if (options.length === 1) rows.set(key, options[0].row)
    else {
      options.sort((a, b) => Number(b.local) - Number(a.local) || cmp(bodyKey(a.row), bodyKey(b.row)))
      conflicts.push({ key, options })
    }
  }
  return { rows, conflicts, members }
}
export function resolveMerge(
  plan: Plan,
  decisions: Map<Key, number>,
  actor: string,
  now = Date.now(),
): Merged {
  const rows = new Map(plan.rows)
  for (const { key, options } of plan.conflicts) {
    const index = decisions.get(key)
    if (index === undefined || !options[index]) throw new Error('还有未选择的版本')
    const versions = options.map((o) => o.row)
    let chosen = options[index].row.value
    if (chosen?.kind === 'activity') {
      // Two independent restarts have different round IDs. Preserve every
      // historical round and let the selected activity decide the current one.
      const rounds = chosen.rounds
      const others = new Set(
        versions.flatMap((v) => (v.value?.kind === 'activity' ? v.value.rounds : [])),
      )
      for (const r of rounds) others.delete(r)
      if (others.size)
        chosen = {
          ...chosen,
          rounds: [...rounds.slice(0, -1), ...Array.from(others).sort(), rounds.at(-1)!],
        }
    }
    rows.set(key, changed(versions, chosen, actor, now))
  }
  const removed = new Map<string, string[]>()
  for (const [key, row] of rows) {
    if (row.value || !key.startsWith('category/')) continue
    const id = key.slice('category/'.length)
    const ids = [...(plan.members.get(id) ?? [])].filter((a) => rows.get(`activity/${a}`)?.value)
    removed.set(id, ids.sort())
  }
  if (removed.size) {
    for (const { key, value } of detachCategories(rows, removed, uncategorized(rows, now)).edits) {
      const old = rows.get(key)
      rows.set(
        key,
        old ? changed([old], value, actor, now) : { key, value, clock: { [actor]: 1 }, changedAt: now },
      )
    }
  }
  // Equal names created on separate installations are distinct entities.
  // Keep both IDs and all references. Disambiguate deterministically.
  const renamed: string[] = []
  for (const kind of ['category', 'combo'] as const) {
    const items = [...rows.values()]
      .filter((r) => r.value?.kind === kind)
      .sort((a, b) => cmp(a.key, b.key))
    const reserved = new Set(items.map((r) => normalized((r.value as { name: string }).name)))
    const seen = new Set<string>()
    for (const row of items) {
      const item = row.value
      if (!item || item.kind !== kind) continue
      const id = normalized(item.name)
      if (!seen.has(id)) {
        seen.add(id)
        continue
      }
      let name = '',
        n = 1
      do {
        const suffix = '（' + ++n + '）'
        const chars = Array.from(item.name)
        let length = item.name.length
        while (length + suffix.length > 80) length -= chars.pop()!.length
        name = chars.join('') + suffix
      } while (reserved.has(normalized(name)))
      reserved.add(normalized(name))
      rows.set(row.key, changed([row], { ...item, name }, actor, now))
      renamed.push(name)
    }
  }
  new Journal(rows)
  return { rows, renamed }
}
export function delta(base: Rows, desired: Rows) {
  return Array.from(desired.values()).filter((next) => {
    const old = base.get(next.key)
    if (!old) return true
    return (
      old.changedAt !== next.changedAt ||
      bodyKey(old) !== bodyKey(next) ||
      Object.keys(next.clock).length !== Object.keys(old.clock).length ||
      Object.entries(next.clock).some(([k, n]) => old.clock[k] !== n)
    )
  })
}
