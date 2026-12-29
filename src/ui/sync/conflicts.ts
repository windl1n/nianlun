import {
  currentRound,
  type Body,
  statFields,
  type StatKey,
  type Entry,
  type Correction,
} from '../../domain/model'
import { byTime, fmt, statusText, sum } from '../../domain/journal'
import type { Plan } from '../../sync/merge'
import { appearance, themeLabels } from '../appearance'

// Conflict review may include entities that have never been seen locally.
// Build display names from all proposed versions. Only count unambiguous
// records when comparing two independently restarted activities.
export function describePlan(plan: Plan) {
  const names = new Map<string, Set<string>>()
  const rounds = new Map<string, number>()
  type Event = Entry | Correction
  const byRound = new Map<string, Event[]>()
  const rid = (a: string, round: string) => a + '/' + round
  function index(item: Body | null) {
    if (!item || (item.kind !== 'activity' && item.kind !== 'category')) return
    const key = item.kind + '/' + item.id
    if (!names.has(key)) names.set(key, new Set())
    names.get(key)!.add(item.name)
    if (item.kind === 'activity')
      item.rounds.forEach((round, i) => rounds.set(rid(item.id, round), i + 1))
  }
  for (const { value } of plan.rows.values()) {
    index(value)
    if (value?.kind === 'entry' || value?.kind === 'correction') {
      const key = rid(value.a, value.round)
      if (!byRound.has(key)) byRound.set(key, [])
      byRound.get(key)!.push(value)
    }
  }
  for (const conflict of plan.conflicts) for (const { row } of conflict.options) index(row.value)
  function name(kind: 'category' | 'activity', id: string) {
    const options = names.get(kind + '/' + id)
    return options ? [...options].join(' / ') : kind === 'category' ? '新增分类' : '新增活动'
  }
  const list = (parts: (string | undefined)[]) => parts.filter(Boolean).join(' · ')
  return (item: Body | null) => {
    if (!item) return '已删除'
    switch (item.kind) {
      case 'entry':
      case 'correction': {
        const n = rounds.get(rid(item.a, item.round))
        return list([
          name('activity', item.a),
          n && n > 1 ? '第 ' + n + ' 遍' : '',
          item.date,
          item.kind === 'entry' ? fmt(item.min) : '',
          item.kind === 'entry' && item.eff !== 1 ? '有效度 ' + item.eff : '',
          item.pos === null ? '' : '进度 ' + item.pos,
          item.kind === 'entry' ? item.note : '',
        ])
      }
      case 'activity': {
        const related = byRound.get(rid(item.id, currentRound(item))) || []
        const total = sum(related, (row) => (row.kind === 'entry' ? row.min : 0))
        const latest = related.filter((r) => r.pos !== null).sort(byTime)[0]
        return list([
          item.name,
          name('category', item.cat),
          statusText[item.status],
          '第 ' + item.rounds.length + ' 遍',
          '本遍 ' + fmt(total),
          item.unit
            ? '进度 ' + (latest?.pos ?? 0) + (item.total ? ' / ' + item.total : '') + ' ' + item.unit
            : '',
          item.step ? item.step + ' 分钟' : '跟随全局',
          item.eff ? '启用有效度' : '关闭有效度',
          item.pin ? (item.pinOrder ? '置顶顺序 ' + item.pinOrder : '置顶') : '不置顶',
          appearance(item),
        ])
      }
      case 'category':
        return list([item.name, appearance(item)])
      case 'combo':
        return list([
          item.name,
          ...item.cats.map((c) => '整类「' + name('category', c) + '」'),
          ...item.ids.map((id) => '活动「' + name('activity', id) + '」'),
        ])
      case 'preferences':
        return list([
          item.step + ' 分钟',
          item.groups ? '按分类' : '按活动',
          themeLabels[item.theme ?? 'mist'] + '主题',
          '活动默认显示' + (item.activityTab === 'all' ? '全部' : '进行中'),
          item.closed.length
            ? '折叠 ' + item.closed.map((c) => name('category', c)).join('、')
            : '分类全部展开',
          ...Object.keys(statFields).map((key) => {
            const k = key as StatKey
            return statFields[k][2].find((o) => o[0] === item.stats[k])?.[1]
          }),
        ])
    }
  }
}

export const formatSyncTime = (stamp: number) =>
  stamp ? new Date(stamp).toLocaleString('zh-CN') : '原型导入'
