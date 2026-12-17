import { test, expect, boot, choose, dialog, submit, nav, act, sum, record, file } from './fixtures'
import { entry, fixture } from '../support/journal'
import { exportFile, openDocument, protectFile } from '../../src/domain/backup'
import { plus } from '../../src/domain/calendar'
import { Journal } from '../../src/domain/journal'
import { performance } from 'node:perf_hooks'

test('长期手记，十年每日两笔，跨端通用文件恢复、统计、追加后再导出', async ({ page: p }) => {
  test.setTimeout(150000)
  p.setDefaultTimeout(30000)
  await boot(p)
  const start = '2026-12-13'
  const count = 3652
  const original = fixture(
    Array.from({ length: count }, (_, i) => {
      const date = plus(start, -i)
      return [
        entry('p' + i, {
          date,
          ord: (count - i) * 2,
          note: '虚构琴谱练习第 ' + i + ' 天，音阶与和弦 🎹',
          eff: 0.8,
        }),
        entry('t' + i, {
          date,
          ord: (count - i) * 2 + 1,
          note: '动画第 ' + i + ' 天',
          a: 't',
          min: 10,
          pos: (i % 12) + 1,
        }),
      ]
    }).flat(),
  )
  const text = await protectFile(exportFile(original))
  await nav(p, 'settings')
  const base = performance.now()
  await choose(p, text)
  await expect(dialog(p)).toContainText('7304 笔', { timeout: 30000 })
  await submit(p)
  await expect(dialog(p)).toHaveCount(0, { timeout: 45000 })
  await nav(p, 'home')
  await expect(sum(p)).toHaveText('210')
  const imported = performance.now()
  await p.reload()
  await expect(sum(p)).toHaveText('210', { timeout: 30000 })
  const opened = performance.now()
  await expect(p.locator('.nl-entry')).toHaveCount(20)
  await act(p, 'search:entries').click()
  const query = p.locator('#nl-entry-query')
  await query.fill('音阶 和弦')
  await expect(p.locator('.nl-entry-search')).toContainText('3652 笔')
  await query.fill('音阶 3651')
  await expect(p.locator('.nl-entry')).toHaveCount(1)
  await expect(act(p, 'edit:p3651')).toContainText('练习第 3651 天')
  await act(p, 'search:entries').click()
  await p.locator('.nl-table-row').filter({ hasText: '练琴' }).locator('.nl-cell.chosen').click()
  await record(p, 20, '十年后新的一笔')
  await expect(sum(p)).toHaveText('230')
  const written = performance.now()
  await nav(p, 'ring')
  await expect(p.locator('.nl-fraction')).toHaveAttribute('data-total', String(347 * 30 + 20))
  await act(p, 'mode:years').click()
  await expect(p.locator('#nl-stats-graph')).toBeVisible()
  await act(p, 'skyunit:days').click()
  await expect(p.locator('#nl-stats-graph')).toBeVisible()
  const drawn = performance.now()
  const after = await openDocument(await file(p))
  expect(after.checked).toBe(true)
  const db = new Journal(after.rows)
  expect(db.entries).toHaveLength(count * 2 + 1)
  expect(db.minutes(db.entries)).toBe(count * 30 + 20)
  expect(db.minutes(db.entries, true)).toBe(count * 26 + 20)
  const check = performance.now()
  for (const [key, row] of original) expect(after.rows.get(key)).toEqual(row)
  console.log(
    'Sample bytes',
    Buffer.byteLength(text),
    'elapsed ms [import, reopen, append, charts, export+decode]',
    [imported - base, opened - imported, written - opened, drawn - written, check - drawn].map(
      Math.round,
    ),
  )
})
