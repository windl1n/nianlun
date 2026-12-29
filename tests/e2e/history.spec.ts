import { test, expect, act, boot, dialog, nav, record, restoreJSON, sum, submit } from './fixtures'
import { entry, fixture } from '../support/journal'
import { exportFile } from '../../src/domain/backup'

const sample = exportFile(
  fixture([
    entry('before', { date: '2024-02-29', note: 'ＥＴＵＤＥ 练习' }),
    entry('now', { note: 'Etude 2' }),
    entry('t8', { a: 't', pos: 8, note: '上半集' }),
    entry('month', { date: '2024-02', monthly: true, note: 'ETUDE', min: 40 }),
  ]),
)

test('从记录流水搜索全部日期、编辑旧记录并跳回闰日，月份补录保持独立', async ({ page: p }) => {
  await boot(p)
  await restoreJSON(p, sample)
  await nav(p, 'home')
  await p.keyboard.press('/')
  const search = p.locator('#nl-entry-query')
  await expect(search).toBeFocused()
  await search.fill('音乐 etude')
  await expect(p.locator('.nl-entry-search')).toContainText('3 笔 · 1小时20分钟')
  await expect(p.locator('.nl-entry')).toHaveCount(3)
  await expect(sum(p)).toHaveText('40')
  await act(p, 'edit:month').click()
  await expect(dialog(p)).toContainText('修改月度补录')
  await act(p, 'close').click()
  await search.fill('未命中')
  await expect(p.locator('.nl-stream')).toContainText('没有匹配的记录')
  await p.getByText('清空关键词').click()
  await expect(search).toBeFocused()
  await expect(act(p, 'edit:month')).toHaveCount(0)
  await search.fill('上半集')
  await expect(act(p, 'edit:t8')).toContainText('第 8 集 · 上半集')
  await search.press('Enter')
  await p.keyboard.press('Escape')
  await expect(search).toHaveValue('')
  await search.press('Escape')
  await expect(search).toHaveCount(0)
  await expect(act(p, 'search:entries')).toBeFocused()
  await act(p, 'search:entries').click()
  await search.fill('2024-02-29')
  await act(p, 'edit:before').click()
  await dialog(p).locator('[name=note]').fill('改后/仍是闰日')
  await submit(p)
  await expect(act(p, 'edit:before')).toContainText('改后/仍是闰日')
  await p.getByRole('button', { name: '查看 2024-02-29 的记录' }).click()
  await expect(search).toHaveCount(0)
  await expect(act(p, 'focus:2024-02-29')).toHaveAttribute('aria-pressed', 'true')
  await expect(sum(p)).toHaveText('20')
  await expect(act(p, 'peek:2024-02-29')).toContainText('2 月投入')
  await expect(act(p, 'edit:month')).toHaveCount(0)
})

test('手机直接跳到指定日、历史周快速补记、回到本周，跨年与日期下界不溢出', async ({ page: p }) => {
  await p.setViewportSize({ width: 320, height: 630 })
  await boot(p)
  await restoreJSON(p, sample)
  await nav(p, 'home')
  const jump = p.getByLabel('跳转到日期')
  await jump.fill('2024-02-29')
  await expect(sum(p)).toHaveText('20')
  await expect(act(p, 'peek:2024-02-29')).toBeVisible()
  await act(p, 'quick').click()
  await expect(dialog(p)).toContainText('2024年2月29日')
  await dialog(p).locator('[data-act="add:p:2024-02-29"]').click()
  await expect(dialog(p)).toContainText('补记')
  await expect(dialog(p).locator('[name=date]')).toHaveValue('2024-02-29')
  await record(p, 20, '闰日补记')
  await expect(sum(p)).toHaveText('40')
  await act(p, 'week:0').click()
  await act(p, 'week:-1').click()
  await act(p, 'quick').click()
  await dialog(p).locator('[data-act="add:p:2026-12-06"]').click()
  await expect(dialog(p).locator('[name=date]')).toHaveValue('2026-12-06')
  await record(p, 10, '上周补记')
  await expect(sum(p)).toHaveText('10')
  await jump.fill('1901-01-01')
  await expect(act(p, 'week:-1')).toBeDisabled()
  await expect(act(p, 'focus:1900-12-31')).toBeDisabled()
  await expect(act(p, 'focus:1901-01-01')).toHaveAttribute('aria-pressed', 'true')
  await expect(p.locator('.nl-week').evaluate((el) => el.scrollWidth <= el.clientWidth)).resolves.toBe(
    true,
  )
  await p.setViewportSize({ width: 392, height: 735 })
  const title = p.locator('.nl-week-jump > span')
  await expect(title).toHaveText('1900年12月–1901年1月')
  const endMonthLines = await title.evaluate((el) => {
    const range = document.createRange()
    range.selectNodeContents(el)
    range.setStart(el.firstChild!, el.textContent!.indexOf('1901'))
    return range.getClientRects().length
  })
  expect(endMonthLines).toBe(1)
  await act(p, 'week:0').click()
  await expect(jump).toHaveValue('2026-12-13')
  await expect(sum(p)).toHaveText('40')
})
