import { test, expect, act, nav, boot, restoreJSON } from './fixtures'
import { entry, fixture } from '../support/journal'
import { exportFile } from '../../src/domain/backup'
import type { Page } from '@playwright/test'

const days = [
  entry('old', { date: '2018-01-01', min: 60 }),
  entry('prior', { date: '2023-12-31', min: 10 }),
  entry('feb', { date: '2024-02-29', min: 20 }),
  entry('end', { date: '2024-12-31', min: 30 }),
  entry('next', { date: '2025-01-01', min: 110 }),
  entry('winter', { date: '2026-02-13', min: 35, eff: 2 }),
  entry('spring', { date: '2026-03-13', min: 60 }),
  entry('a', { date: '2026-12-01', min: 20 }),
  entry('b', { date: '2026-12-02', min: 40, eff: 0 }),
  entry('c', { date: '2026-12-03', min: 40, eff: 0.5 }),
  entry('d', { date: '2026-12-04', min: 40, eff: 1.5 }),
  entry('e', { date: '2026-12-05', min: 70 }),
  entry('f', { date: '2026-12-06', min: 170 }),
  entry('historic', { date: '2026-12', min: 40, monthly: true }),
]
const setup = async (p: Page) => {
  await boot(p)
  await restoreJSON(p, exportFile(fixture(days)))
  await nav(p, 'ring')
}
const attr = async (p: Page, s: string, k: string) => {
  const value = await p.locator(s).first().getAttribute(k)
  expect(value).not.toBeNull()
  return Number(value)
}
const click = (p: Page, k: string) => act(p, k).click()
const capacity = (p: Page) => attr(p, '.nl-fraction', 'data-capacity')
const total = (p: Page) => attr(p, '.nl-fraction', 'data-total')
const raw = (p: Page) => attr(p, '.nl-fraction-raw', 'data-total')
const marks = (p: Page, filter = 'path[data-date]', key = 'data-min') =>
  p
    .locator(filter)
    .evaluateAll((nodes, key) => nodes.reduce((n, path) => n + Number(path.getAttribute(key)), 0), key)
const sane = (p: Page) =>
  expect(
    p.locator(
      '#nl-stats-graph [d*="NaN"], #nl-stats-graph [d*="Infinity"], #nl-stats-graph [d*="undefined"]',
    ),
  ).toHaveCount(0)
test('波形、音阶、生长纹和 24 小时按日分配，参考线与满刻度独立于口径', async ({ page: p }) => {
  await setup(p)
  await click(p, 'mode:month')
  expect(await total(p)).toBe(420)
  expect(await marks(p)).toBe(380)
  const sample = (d: string, kind = 'nl-pulse') =>
    attr(p, '.' + kind + '[data-sample="2026-12-' + d + '"]', 'data-height')
  expect(await sample('02')).toBeCloseTo(2 * (await sample('01')), 1)
  const limit = await attr(p, '#nl-stats-graph', 'data-limit')
  await click(p, 'weight:e')
  expect(await raw(p)).toBe(420)
  expect(await total(p)).toBe(380)
  expect(await attr(p, '#nl-stats-graph', 'data-limit')).toBe(limit)
  expect(await marks(p)).toBe(340)
  await expect(p.locator('.nl-pulse[data-sample="2026-12-02"]')).toHaveCount(0)
  expect(await sample('02', 'nl-ghost')).toBeGreaterThan(0)
  expect(await sample('03')).toBeCloseTo(0.5 * (await sample('03', 'nl-ghost')), 1)
  expect(await sample('04')).toBeCloseTo(1.5 * (await sample('04', 'nl-ghost')), 1)
  await click(p, 'scale:steps')
  await expect(p.locator('.nl-rules')).toContainText('每格 20分钟')
  const pile = p.locator('[data-sample="2026-12-05"].nl-block-pile rect')
  expect(
    await pile.evaluateAll((nodes) => nodes.map((r) => Number(r.getAttribute('data-amount')))),
  ).toEqual([20, 20, 20, 10])
  expect(Number(await pile.last().getAttribute('height'))).toBeCloseTo(
    Number(await pile.first().getAttribute('height')) / 2,
  )
  await expect(p.locator('.nl-block-pile[data-sample="2026-12-08"]')).toHaveCount(0)
  await click(p, 'scale:growth')
  await expect(p.locator('.nl-wave-surface')).toHaveCount(1)
  await expect(p.locator('.nl-ghost').first()).toBeAttached()
  await click(p, 'scale:clock')
  expect(await marks(p, '[data-range]', 'data-time')).toBe(340)
  await p.locator('path[data-date="2026-12-03"]').dispatchEvent('click')
  await expect(p.locator('.nl-brief')).toContainText('记录 40分钟 · 有效 20分钟')
  await expect(p.locator('.nl-cat-legend')).toContainText('音乐')
  await sane(p)
})
test('年轮自然月和周按当年边界截断，2 月闰日内环占比固定', async ({ page: p }) => {
  await setup(p)
  expect(await total(p)).toBe(515)
  expect(await marks(p)).toBe(515)
  await click(p, 'scale:weeks')
  expect(await total(p)).toBe(515)
  expect(await marks(p)).toBe(475)
  await click(p, 'period:-1')
  await click(p, 'period:-1')
  expect(await capacity(p)).toBe(8784 * 60)
  expect(await marks(p)).toBe(50)
  expect(await attr(p, 'path[data-date="2024-12-30"]', 'data-min')).toBe(30)
  await p.locator('path[data-date="2024-12-30"]').dispatchEvent('click')
  await expect(p.locator('.nl-week-links button')).toHaveCount(2)
  await click(p, 'scale:petals')
  expect(await marks(p)).toBe(50)
  await click(p, 'scale:clock')
  expect(await marks(p, '[data-range]', 'data-time')).toBe(50)
  await p.locator('path[data-date="2024-02"]').dispatchEvent('click')
  await p.locator('.nl-ring-right [data-act="mode:month"]').click()
  await expect(p.locator('path[data-date]')).toHaveCount(29)
  expect(await capacity(p)).toBe(696 * 60)
  const share = await attr(p, '.nl-fraction', 'data-share')
  expect(share).toBeCloseTo(20 / (696 * 60), 8)
  await click(p, 'scale:steps')
  expect(await attr(p, '.nl-fraction', 'data-share')).toBe(share)
  await p.locator('path[data-date="2024-02-29"]').dispatchEvent('click')
  await expect(p.locator('.nl-brief')).toContainText('2月29日')
  await p.locator('#nl-stats-graph').press('ArrowRight')
  await expect(p.locator('.nl-brief')).toContainText('3月1日')
})
test('十二月轮反转保留日期和总量，2 月与 3 月同号对比、缺失日禁用', async ({ page: p }) => {
  await setup(p)
  await click(p, 'mode:stack')
  await expect(p.locator('path[data-date]')).toHaveCount(365)
  const selected = p.locator('path[data-date="2026-02-13"]')
  await selected.dispatchEvent('click')
  await expect(p.locator('.nl-brief')).toContainText('2月13日')
  const before = await selected.getAttribute('d')
  await click(p, 'stack-order')
  expect(await selected.getAttribute('d')).not.toEqual(before)
  expect(await total(p)).toBe(515)
  await expect(p.locator('.nl-brief')).toContainText('2月13日')
  await click(p, 'weight:e')
  const feb = act(p, 'pick-day:2026-02-13')
  await expect(feb.locator('b')).toHaveText('70')
  await expect(feb.locator('small')).toHaveText('35')
  await click(p, 'pick-day:2026-03-13')
  await expect(p.locator('.nl-brief')).toContainText('3月13日')
  await p.locator('path[data-date="2026-01-31"]').dispatchEvent('click')
  await expect(p.getByLabel('2 月 31 日，本月没有该日')).toBeDisabled()
  await sane(p)
})
test('星轨跨六年、月初角度、累积弧长、空白年、闰日对齐和实际占比', async ({ page: p }) => {
  await setup(p)
  await click(p, 'mode:years')
  const orbits = () =>
    p.locator('[data-orbit]').evaluateAll((xs) => xs.map((x) => Number(x.getAttribute('data-orbit'))))
  expect(await orbits()).toEqual([2021, 2022, 2023, 2024, 2025, 2026])
  await expect(p.locator('path[data-date]')).toHaveCount(72)
  await expect(p.locator('[data-trail^="2021-"]')).toHaveCount(0)
  const march = '[data-trail="2026-03"]'
  const end = await attr(p, march, 'data-end'),
    scale = await attr(p, march, 'data-scale')
  expect(await attr(p, march, 'data-start')).toBe(60)
  expect(end).toBeCloseTo(60 + (30 * 60) / scale)
  await expect(p.locator('[data-end-for="2026-03"]')).toHaveCount(1)
  await click(p, 'skystyle:heat')
  expect(await attr(p, march, 'data-start')).toBe(60)
  expect(await attr(p, march, 'data-end')).toBe(90)
  await click(p, 'skystyle:trail')
  await click(p, 'skyspan')
  expect(await attr(p, march, 'data-scale')).toBe(31 * 1440)
  await click(p, 'weight:e')
  await expect(p.locator('[data-origin="2026-02"]')).toHaveCount(1)
  await p.locator('path[data-date="2024-02"]').dispatchEvent('click')
  expect(await orbits()).toEqual([2021, 2022, 2023, 2024, 2025, 2026])
  await click(p, 'skyunit:days')
  expect(await capacity(p)).toBe(696 * 60)
  await expect(p.locator('path[data-date="2024-02-29"]')).toHaveCount(1)
  await expect(p.locator('path[data-date="2025-02-29"]')).toHaveCount(0)
  await click(p, 'skyzoom')
  await expect(p.locator('path[data-date]')).toHaveCount(2191)
  await expect(p.locator('.nl-ghost').first()).toBeAttached()
  expect(await capacity(p)).toBe(8784 * 60)
  await click(p, 'skyunit:months')
  for (let i = 0; i < 3; i++) await click(p, 'orbit-period:-1')
  expect(await orbits()).toEqual([2018, 2019, 2020, 2021, 2022, 2023])
  await click(p, 'orbit:2018')
  expect(await total(p)).toBe(60)
  await click(p, 'query:fun')
  expect(await orbits()).toEqual([2018, 2019, 2020, 2021, 2022, 2023])
  expect(await total(p)).toBe(0)
  await expect(p.locator('[data-trail]')).toHaveCount(0)
  await sane(p)
})
test('空手记、全零有效度、投入超出容量时图形封顶但数值保留', async ({ page: p }) => {
  await boot(p)
  await nav(p, 'ring')
  for (const k of ['mode:month', 'mode:stack', 'mode:year', 'mode:years']) {
    await click(p, k)
    expect(await total(p)).toBe(0)
    await sane(p)
  }
  await restoreJSON(
    p,
    exportFile(
      fixture([
        entry('a', { min: 1440, eff: 0 }),
        entry('b', { min: 1440, eff: 0 }),
        entry('c', { date: '2026-12', monthly: true, min: 44640, eff: 0 }),
      ]),
    ),
  )
  await nav(p, 'ring')
  await click(p, 'mode:month')
  await click(p, 'scale:clock')
  expect(await total(p)).toBe(47520)
  expect(await attr(p, '.nl-fraction', 'data-share')).toBe(1)
  await click(p, 'weight:e')
  expect(await raw(p)).toBe(47520)
  expect(await total(p)).toBe(0)
  await sane(p)
})
