import { expect, test } from 'vitest'
import { Journal, matches } from '../../src/domain/journal'
import { currentRound, keyOf, preferencesSchema, defaults, type Activity } from '../../src/domain/model'
import { binsFor, stepForBlocks, weeksInYear, ratioText } from '../../src/domain/period'
import { fixture, entry } from '../support/journal'
import { initialRows, exportFile, decodeFile } from '../../src/domain/backup'
import { examples } from '../../src/domain/demo'
import { monday, normalizeDay, plus, daysIn } from '../../src/domain/calendar'
const today = '2026-12-13'
test('旧备份保留原有偏好形状，未知主题和活动页选项分别回退', () => {
  const old = defaults()
  expect(preferencesSchema.parse(old)).toStrictEqual(old)
  expect(preferencesSchema.parse({ ...old, theme: 'future', activityTab: 'all' })).toMatchObject({
    theme: undefined,
    activityTab: 'all',
  })
  expect(preferencesSchema.parse({ ...old, theme: 'clay', activityTab: 'pause' })).toMatchObject({
    theme: 'clay',
    activityTab: undefined,
  })
})
test('查看历史进度包含当天修正，再来一遍后当前进度从零开始', () => {
  const rows = fixture([
    entry('watch', { a: 't', date: '2026-12-10', pos: 7 }),
    { kind: 'correction', id: 'fix', a: 't', date: '2026-12-10', round: 'first', ord: 2, pos: 8 },
  ])
  const db = new Journal(rows)
  const activity = { ...db.activity('t'), rounds: ['first', 'again'] }
  expect(db.progressAt(activity, '2026-12-09', today)).toBe(0)
  expect(db.progressAt(activity, '2026-12-10', today)).toBe(8)
  expect(db.progressAt(activity, today, today)).toBe(0)
})
test('仅当前遍最后生效的进度能自动完成，按日期、同日顺序和修正判定', () => {
  const first = entry('early', { a: 't', pos: 7 })
  const last = entry('late', { a: 't', pos: 8, ord: 3 })
  const db = new Journal(
    fixture([
      first,
      { kind: 'correction', id: 'fix', a: 't', date: today, round: 'first', ord: 2, pos: 6 },
      last,
    ]),
  )
  const a = db.activity('t')
  expect(db.reachesTotal(a, 12, today)).toBe(true)
  expect(db.reachesTotal(a, 12, today, first)).toBe(false)
  expect(db.reachesTotal(a, 12, today, last)).toBe(true)
  expect(db.reachesTotal(a, 12, '2026-12-12', last)).toBe(false)
  expect(db.reachesTotal({ ...a, rounds: ['first', 'again'] }, 12, today, last)).toBe(false)
  expect(db.reachesTotal({ ...a, status: 'done' }, 12, today)).toBe(false)
  expect(db.reachesTotal({ ...a, total: null }, 12, today)).toBe(false)
  expect(db.reachesTotal(a, '', today)).toBe(false)
})
const ledger = () => {
  const rows = [10, 20, 20, 20, 20].map((min, i) =>
    entry('p' + i, { min, ord: i, date: plus('2026-12-07', [0, 1, 3, 6, 6][i]) }),
  )
  rows.push(
    entry('e8', { a: 't', ord: 10, pos: 8 }),
    entry('e7', { a: 't', ord: 11, date: '2026-12-09', pos: 7 }),
  )
  return rows
}
test('七笔与月度补录，导出后各口径一致', () => {
  const month = entry('month', { monthly: true, date: '2026-12', min: 40 })
  const raw = fixture([...ledger(), month])
  for (const rows of [raw, decodeFile(exportFile(raw)).rows]) {
    const db = new Journal(rows)
    const dated = db.entries.filter((r) => !r.monthly)
    expect(db.minutes(dated.filter((r) => r.a === 'p'))).toBe(90)
    expect(db.minutes(dated.filter((r) => r.a === 't'))).toBe(40)
    expect(db.progress(db.activity('t'))).toBe(8)
    expect(db.minutes(db.entries)).toBe(170)
    expect(dated).toHaveLength(7)
    expect(db.minutes(dated)).toBe(130)
    expect(db.minutes(db.byDate.get(today)!)).toBe(60)
    expect(binsFor(db, db.entries, 2026, 0, false, today)[11].value).toBe(170)
    expect(binsFor(db, db.entries, 2026, 12, false, today).reduce((n, d) => n + d.raw, 0)).toBe(130)
    expect(weeksInYear(db, db.entries, 2026, false, today).reduce((n, d) => n + d.raw, 0)).toBe(130)
  }
})
test('手动修正与轮次互不覆盖，按归属日选位置', () => {
  const base = new Journal(fixture())
  const a: Activity = { ...base.activity('t'), rounds: ['first', 'again'] }
  const db = new Journal(
    initialRows(
      [
        ...base.categories,
        a,
        entry('1', { a: a.id, pos: 8 }),
        entry('2', { a: a.id, pos: 2, round: currentRound(a) }),
        { kind: 'correction', id: 'update', a: a.id, round: 'again', pos: 1, date: today, ord: 90 },
        entry('3', { a: a.id, round: 'again', pos: 3, ord: 100, date: '2026-12-01' }),
      ],
      'x',
    ),
  )
  expect(db.progress(a)).toBe(1)
  expect(db.progress(a, 'first')).toBe(8)
  expect(db.progress(a, 'again', '2026-12-11')).toBe(3)
  expect(db.entries).toHaveLength(3)
  expect(db.minutes(db.entries)).toBe(60)
})
test('有效度按活动选择生效，折算无步长限制，整类与单项去重', () => {
  const db = new Journal(
    fixture([
      entry('1', { min: 60, eff: 0.8 }),
      entry('2', { min: 30, eff: 1.2 }),
      entry('3', { a: 't', min: 40, eff: 2 }),
    ]),
  )
  expect(db.minutes(db.entries)).toBe(130)
  expect(db.minutes(db.entries, true)).toBe(124)
  expect(db.selected(db.combos[0])).toEqual([db.activity('t')])
  expect(db.actual(entry('four', { min: 10, eff: 0.7 }), true)).toBe(7)
  expect(db.actual(entry('five', { min: 40, eff: 0 }), true)).toBe(0)
  expect(db.selected({ cats: ['music'], ids: ['p', 't'] })).toHaveLength(2)
  const a = { ...db.activity('p'), step: 5 }
  expect(keyOf(a)).toBe('activity/p')
  expect(db.defaultMinutes(a)).toBe(db.last.get('p')?.min)
})
test('日历含闰日和截断周，内环取完整周期', () => {
  expect(monday('2024-01-01')).toBe('2024-01-01')
  expect(normalizeDay(2023, 2, 29, today)).toBe('2023-02-28')
  expect(daysIn(2024, 2)).toBe(29)
  expect(ratioText(1250, 31 * 1440)).toBe('2.80%')
  const db = new Journal(
    fixture(
      ['2023-12-31', '2024-01-01', '2024-02-29', '2024-12-31', '2025-01-01'].map((date, i) =>
        entry('y' + i, { date }),
      ),
    ),
  )
  for (const y of [2023, 2024, 2025]) {
    const weeks = weeksInYear(db, db.entries, y, false, today)
    expect(weeks[0].key).toBe(y + '-01-01')
    expect(weeks.at(-1)?.end).toBe(y + '-12-31')
    expect(weeks.reduce((n, w) => n + w.full, 0)).toBe((y === 2024 ? 8784 : 8760) * 60)
    expect(weeks.reduce((n, w) => n + w.value, 0)).toBe(y === 2024 ? 60 : 20)
  }
  expect(stepForBlocks([{ raw: 170, adjusted: 85 }], 10)).toBe(20)
  expect(stepForBlocks([{ raw: 0, adjusted: 0 }], 5)).toBe(5)
})
test('原型样本对照、跨字段搜索与全角英文字母', () => {
  const db = new Journal(examples(today))
  expect(db.minutes(db.entries.filter((r) => r.date.startsWith('2026-12')))).toBe(1250)
  expect(db.progress(db.activity('b'))).toBe(126)
  expect(matches(' JAZZ 音乐 ', '音乐', 'Ｊａｚｚ Piano')).toBeTruthy()
  expect(matches('piano 弹', '音乐', 'jazz piano')).toBeFalsy()
})

test('流水关键词跨活动、分类、进度、日期与备注，月度补录只进入搜索结果', () => {
  const db = new Journal(
    fixture([
      entry('before', { date: '2024-02-29', note: 'ＥＴＵＤＥ 练习' }),
      entry('now', { note: 'Etude 2' }),
      entry('t8', { a: 't', pos: 8, note: '上半集' }),
      entry('month', { date: '2024-02', monthly: true, note: 'ETUDE', min: 40 }),
    ]),
  )
  expect(db.searchEntries('音乐 etUde')).toMatchObject({ count: 3, minutes: 80 })
  expect([...db.searchEntries('练琴 ２０２４－０２').groups.keys()]).toEqual(['2024-02-29', '2024-02'])
  expect(db.searchEntries('2月29日 练习').minutes).toBe(20)
  expect(db.searchEntries('2024年2月').minutes).toBe(60)
  expect(db.searchEntries('2024/2/29').minutes).toBe(20)
  expect(db.searchEntries('2024.2 补录').minutes).toBe(40)
  expect(db.searchEntries('动画 第8集').count).toBe(1)
  expect(db.searchEntries('补录').minutes).toBe(40)
  expect(db.byDate.has('2024-02')).toBe(false)
})
