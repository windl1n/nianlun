import { test, expect, act, boot, nav, dialog, submit, file, restoreJSON } from './fixtures'
import { exportFile, decodeFile } from '../../src/domain/backup'
import { readStats } from '../../src/domain/model'
import { fixture, entry } from '../support/journal'
import { Journal } from '../../src/domain/journal'

test('主题和活动页默认筛选跨重开与导入保留，临时切换只影响这次浏览', async ({ page: p }) => {
  await boot(p)
  await restoreJSON(p, exportFile(fixture()))
  const root = p.locator('#treediary')
  await expect(root).toHaveAttribute('data-theme', 'mist')
  await expect(act(p, 'default-tab:active')).toHaveAttribute('aria-pressed', 'true')
  const ink = () => root.evaluate((el) => getComputedStyle(el).color)
  const colors = new Set([await ink()])
  for (const theme of ['forest', 'clay']) {
    await act(p, 'theme:' + theme).click()
    await expect(root).toHaveAttribute('data-theme', theme)
    colors.add(await ink())
  }
  expect(colors.size).toBe(3)
  await act(p, 'default-tab:all').click()
  await expect(act(p, 'default-tab:all')).toHaveAttribute('aria-pressed', 'true')
  await nav(p, 'activities')
  await expect(act(p, 'tab:all')).toHaveAttribute('aria-pressed', 'true')
  await act(p, 'tab:pause').click()
  await expect(act(p, 'tab:pause')).toHaveAttribute('aria-pressed', 'true')
  await nav(p, 'home')
  await nav(p, 'activities')
  await expect(act(p, 'tab:all')).toHaveAttribute('aria-pressed', 'true')
  await p.reload()
  await expect(root).toHaveAttribute('data-theme', 'clay')
  await expect(act(p, 'tab:all')).toHaveAttribute('aria-pressed', 'true')
  const backup = await file(p)
  await act(p, 'theme:mist').click()
  await act(p, 'default-tab:active').click()
  await expect(act(p, 'default-tab:active')).toHaveAttribute('aria-pressed', 'true')
  await nav(p, 'activities')
  await expect(act(p, 'tab:active')).toHaveAttribute('aria-pressed', 'true')
  await restoreJSON(p, backup)
  await expect(act(p, 'theme:clay')).toHaveAttribute('aria-pressed', 'true')
  await expect(act(p, 'default-tab:all')).toHaveAttribute('aria-pressed', 'true')
})

test('九项偏好跨重开、临时覆盖与入口、有效度回退、重置撤销和导入', async ({ page: p }) => {
  await boot(p)
  await restoreJSON(
    p,
    exportFile(fixture([entry('one', { eff: 1.5 }), entry('two', { a: 't', min: 40 })])),
  )
  await p.locator('#base-unit').selectOption('5')
  await p.locator('#by-cat').check()
  await act(p, 'pref-mode:month').click()
  const values = {
    scale: 'steps',
    yearScale: 'weeks',
    weighted: true,
    stackReverse: true,
    skyUnit: 'days',
    skyStyle: 'heat',
    trueSpan: true,
    skyZoom: false,
  }
  for (const [key, value] of Object.entries(values))
    await p.locator('[data-pref=' + key + ']').selectOption(String(value))
  await expect(p.locator('.nl-solo')).toHaveAttribute('aria-busy', 'false')
  await expect(p.locator('.nl-note')).toContainText('统计偏好已保存')
  await p.reload()
  await expect(p.locator('#base-unit')).toHaveValue('5')
  await expect(p.locator('#by-cat')).toBeChecked()
  await nav(p, 'ring')
  await expect(p.getByRole('group', { name: '时间视图' }).locator('button')).toHaveText([
    '月轮',
    '十二月轮',
    '年轮',
    '历年',
  ])
  const on = async (k: string) => expect(act(p, k)).toHaveAttribute('aria-pressed', 'true')
  await on('mode:month')
  await on('scale:steps')
  await on('weight:e')
  await act(p, 'mode:year').click()
  await on('scale:weeks')
  await act(p, 'mode:years').click()
  await on('skyunit:days')
  await on('skystyle:heat')
  await expect(act(p, 'skyspan')).toHaveCount(0)
  await act(p, 'skystyle:trail').click()
  await on('skyspan')
  await expect(act(p, 'skyzoom')).toContainText('放大')
  await act(p, 'weight:t').click()
  await act(p, 'mode:year').click()
  await act(p, 'period:-1').click()
  await act(p, 'query:fun').click()
  await nav(p, 'activities')
  await nav(p, 'ring')
  await on('mode:month')
  await on('scale:steps')
  await on('query:fun')
  await expect(act(p, 'period:0')).toContainText('2025')
  await expect(act(p, 'weight:e')).toHaveCount(0)
  await act(p, 'reset-filter').click()
  await on('weight:e')
  await nav(p, 'home')
  await p.locator('.nl-forest').click()
  await on('mode:month')
  await on('scale:steps')
  await expect(p.locator('.nl-fraction')).toHaveAttribute('data-total', '70')
  await nav(p, 'activities')
  await act(p, 'detail:p').click()
  await dialog(p).getByText('查看年轮').click()
  await on('mode:year')
  await on('scale:weeks')
  await on('weight:e')
  await expect(p.locator('.nl-fraction')).toHaveAttribute('data-total', '30')
  const original = await file(p)
  expect(new Journal(decodeFile(original).rows).prefs.stats).toEqual({ ...values, mode: 'month' })
  await act(p, 'reset-prefs').click()
  await expect(act(p, 'reset-prefs')).toBeDisabled()
  await act(p, 'undo').click()
  await on('pref-mode:month')
  await act(p, 'reset-prefs').click()
  const reset = new Journal(decodeFile(await file(p)).rows)
  expect(reset.prefs).toMatchObject({ groups: true, step: 5, stats: readStats() })
  expect(reset.combos).toHaveLength(1)
  expect(reset.entries).toHaveLength(2)
  await restoreJSON(p, original)
  await p.reload()
  await on('pref-mode:month')
  await expect(p.locator('[data-pref=scale]')).toHaveValue('steps')
})
