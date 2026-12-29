import { test, expect, act, boot, nav, dialog, submit, demo, file, restoreJSON } from './fixtures'
import { decodeFile, exportFile } from '../../src/domain/backup'
import { Journal } from '../../src/domain/journal'
import { entry, fixture } from '../support/journal'
import type { Page } from '@playwright/test'

const choice = (p: Page, name: string) =>
  dialog(p).locator('.nl-choices label').filter({ hasText: name }).locator('input')
const cat = (p: Page, name: string) =>
  dialog(p).locator('.nl-filter-cat >label').filter({ hasText: name }).locator('input')
const total = (p: Page) => p.locator('.nl-fraction')
const saved = (p: Page, name: string) => p.locator('.nl-query-btn').filter({ hasText: name })
const newName = (p: Page, name: string) => dialog(p).locator('[name=name]').fill(name)
const search = (p: Page) => p.locator('#nl-filter-search')
test('删除分类保留活动和历史，整类筛选改为原活动且可撤销', async ({ page: p }) => {
  await boot(p)
  const original = new Journal(
    fixture([
      entry('episode', { a: 't', pos: 7, note: '片尾曲' }),
      entry('monthly', { a: 't', monthly: true, date: '2026-12', min: 40 }),
      { kind: 'correction', id: 'fix', a: 't', date: '2026-12-13', round: 'first', ord: 2, pos: 8 },
      { kind: 'combo', id: 'shows', name: '追剧', cats: ['anime'], ids: [] },
    ]),
  )
  await restoreJSON(p, exportFile(original.rows))
  await nav(p, 'home')
  await act(p, 'grouping').click()
  await act(p, 'group:anime').click()
  await nav(p, 'ring')
  await act(p, 'filter').click()
  await cat(p, '动画').check()
  await submit(p)
  await nav(p, 'activities')
  const erase = async () => {
    await act(p, 'cat-edit:anime').click()
    await dialog(p).getByRole('button', { name: '删除分类' }).click()
    await expect(dialog(p)).toContainText('1 项活动将移至「未分类」')
    await submit(p)
    await expect(act(p, 'cat-edit:anime')).toHaveCount(0)
    await expect(act(p, 'detail:t')).toContainText('8 / 12 集')
  }
  await erase()
  await act(p, 'undo').click()
  await expect(act(p, 'cat-edit:anime')).toBeVisible()
  await expect(p.getByLabel('编辑分类 未分类')).toHaveCount(0)
  await erase()
  await nav(p, 'ring')
  await expect(act(p, 'temp-filter')).toContainText('灵能百分百')
  await act(p, 'filter').click()
  await expect(choice(p, '灵能百分百')).toBeChecked()
  await act(p, 'close').click()
  await p.reload()
  const db = new Journal(decodeFile(await file(p)).rows)
  const target = db.category(db.activity('t').cat)
  expect(target.name).toBe('未分类')
  expect(db.activity('t')).toEqual({ ...original.activity('t'), cat: target.id })
  expect(db.entries).toEqual(original.entries)
  expect(db.corrections).toEqual(original.corrections)
  expect(db.prefs.closed).toEqual([])
  expect(db.combos).toHaveLength(2)
  for (const combo of db.combos) expect(combo).toMatchObject({ cats: [], ids: ['t'] })
})

test('删除空分类时提示空组合，可取消和撤销', async ({ page: p }) => {
  await boot(p)
  await restoreJSON(
    p,
    exportFile(
      fixture([
        { kind: 'category', id: 'empty', name: '空分类', icon: 'sprout', color: 'pine' },
        { kind: 'combo', id: 'empty', name: '空组合', cats: ['empty'], ids: [] },
      ]),
    ),
  )
  await nav(p, 'activities')
  await expect(act(p, 'cat-edit:empty')).toHaveCount(0)
  await act(p, 'tab:all').click()
  await act(p, 'cat-edit:empty').click()
  const button = dialog(p).getByRole('button', { name: '删除分类' })
  await button.click()
  await expect(dialog(p)).toContainText('1 个空统计组合')
  await dialog(p).getByText('取消').click()
  await button.click()
  await submit(p)
  await expect(act(p, 'cat-edit:empty')).toHaveCount(0)
  await expect(p.getByLabel('编辑分类 未分类')).toHaveCount(0)
  await act(p, 'undo').click()
  await expect(act(p, 'cat-edit:empty')).toBeVisible()
  await nav(p, 'ring')
  await expect(act(p, 'query:empty')).toBeVisible()
})

test('删除有活动的未分类时必须选定去向，所有遍次和状态保留', async ({ page: p }) => {
  await boot(p)
  const db = new Journal(fixture())
  const original = {
    ...db.activity('t'),
    cat: 'other',
    status: 'done' as const,
    rounds: ['first', 'again'],
  }
  await restoreJSON(
    p,
    exportFile(
      fixture([
        { ...db.category('anime'), id: 'other', name: '未分类' },
        { ...original, id: 'rerun' },
        entry('first', { a: 'rerun', pos: 12 }),
        entry('second', { a: 'rerun', round: 'again', pos: 10 }),
      ]),
    ),
  )
  await nav(p, 'activities')
  await act(p, 'tab:all').click()
  await act(p, 'cat-edit:other').click()
  await dialog(p).getByText('删除分类').click()
  await expect(dialog(p).getByText('确认删除')).toBeDisabled()
  await dialog(p).getByRole('combobox').selectOption('anime')
  await submit(p)
  await expect(act(p, 'cat-edit:other')).toHaveCount(0)
  const after = new Journal(decodeFile(await file(p)).rows)
  const moved = after.activity('rerun')
  expect(moved).toEqual({ ...original, id: 'rerun', cat: 'anime' })
  expect(after.progress(moved, 'first')).toBe(12)
  expect(after.progress(moved)).toBe(10)
})

test('搜索不丢隐藏项、Enter 不误交、整类与单项选择互转、命名页返回', async ({ page: p }) => {
  await boot(p)
  await demo(p)
  await nav(p, 'ring')
  await act(p, 'filter').click()
  await expect(act(p, 'save-scope')).toBeDisabled()
  await search(p).fill('琴')
  await choice(p, '练琴').check()
  await search(p).fill('百年')
  await search(p).press('Enter')
  await expect(dialog(p)).toBeVisible()
  await expect(p.locator('.nl-scope-count')).toContainText('1 项未显示')
  await choice(p, '百年孤独').check()
  await expect(p.locator('.nl-scope-count')).toContainText('2 项活动，其中 1 项未显示')
  await act(p, 'save-scope').click()
  await expect(p.locator('.nl-scope-review')).toContainText('练琴')
  await act(p, 'back-filter').click()
  await expect(search(p)).toHaveValue('百年')
  await expect(choice(p, '百年孤独')).toBeChecked()
  await search(p).press('Escape')
  await expect(choice(p, '练琴')).toBeChecked()
  await submit(p)
  await expect(act(p, 'temp-filter')).toContainText('练琴')
  await expect(p.locator('.nl-breakdown .nl-part')).toHaveCount(2)
  await act(p, 'filter').click()
  await search(p).fill('百年')
  await cat(p, '阅读').check()
  await expect(p.locator('.nl-scope-count')).toContainText('3 项活动，其中 2 项未显示')
  await search(p).fill('')
  await expect(choice(p, '小王子')).toBeChecked()
  await choice(p, '百年孤独').uncheck()
  await expect(cat(p, '阅读')).not.toBeChecked()
  await expect(choice(p, '小王子')).toBeChecked()
  await act(p, 'save-scope').click()
  await newName(p, '娱乐')
  await submit(p)
  await expect(dialog(p).getByRole('alert')).toContainText('同名')
  await newName(p, '琴与小王子')
  await submit(p)
  await expect(saved(p, '琴与小王子')).toHaveAttribute('aria-pressed', 'true')
})
test('临时筛选保留原组合，独立创建、编辑、删除与重置不改日期、样式及统计', async ({ page: p }) => {
  await boot(p)
  await demo(p)
  await nav(p, 'ring')
  await act(p, 'mode:month').click()
  await act(p, 'scale:steps').click()
  await act(p, 'period:-1').click()
  await act(p, 'weight:e').click()
  const amount = await total(p).getAttribute('data-total')
  await act(p, 'query:fun').click()
  const original = await total(p).getAttribute('data-total')
  await expect(act(p, 'weight:e')).toHaveCount(0)
  await act(p, 'filter').click()
  await cat(p, '游戏').uncheck()
  await submit(p)
  await expect(act(p, 'temp-filter')).toContainText('动画')
  await act(p, 'filter').click()
  await expect(cat(p, '动画')).toBeChecked()
  await expect(cat(p, '游戏')).not.toBeChecked()
  await act(p, 'close').click()
  await act(p, 'query:fun').click()
  await expect(total(p)).toHaveAttribute('data-total', original!)
  await act(p, 'new-combo').click()
  await expect(dialog(p).locator('input:checked')).toHaveCount(0)
  await expect(p.locator('#nl-sel-save')).toBeDisabled()
  await choice(p, '百年孤独').check()
  await cat(p, '写作').check()
  await newName(p, '读写')
  await submit(p)
  await expect(saved(p, '读写')).toHaveAttribute('aria-pressed', 'true')
  await p.getByLabel('管理组合 读写').click()
  await dialog(p).getByText('编辑组合').click()
  await expect(cat(p, '写作')).toBeChecked()
  await newName(p, '读与写')
  await choice(p, '小王子').check()
  await submit(p)
  await act(p, 'reset-filter').click()
  await expect(act(p, 'reset-filter')).toBeDisabled()
  await expect(act(p, 'scale:steps')).toHaveAttribute('aria-pressed', 'true')
  await expect(act(p, 'weight:e')).toHaveAttribute('aria-pressed', 'true')
  await expect(act(p, 'period:0')).toContainText('11月')
  await expect(total(p)).toHaveAttribute('data-total', amount!)
  await p.getByLabel('管理组合 读与写').click()
  await dialog(p).getByText('删除组合').click()
  await expect(dialog(p)).toContainText('读与写')
  await submit(p)
  await expect(saved(p, '读与写')).toHaveCount(0)
  await expect(saved(p, '娱乐')).toBeVisible()
  await expect(total(p)).toHaveAttribute('data-total', amount!)
})
test('稳定分类改名沿用整类组合，未来活动只进入整类，重复条件按一笔计', async ({ page: p }) => {
  await boot(p)
  await restoreJSON(
    p,
    exportFile(fixture([entry('one', { a: 't', min: 40 }), entry('two', { min: 20 })])),
  )
  await nav(p, 'ring')
  await act(p, 'query:fun').click()
  await expect(total(p)).toHaveAttribute('data-total', '40')
  await act(p, 'new-combo').click()
  await choice(p, '灵能百分百').check()
  await newName(p, '单项')
  await submit(p)
  await nav(p, 'activities')
  await p.getByLabel('编辑分类 动画').click()
  await dialog(p).locator('[name=catTitle]').fill('影像')
  await submit(p)
  await p.getByLabel('在影像中新建活动').click()
  await newName(p, '纪录片')
  await submit(p)
  await p.getByLabel('记录纪录片').click()
  await submit(p)
  await nav(p, 'ring')
  await expect(total(p)).toHaveAttribute('data-total', '40')
  await act(p, 'query:fun').click()
  await expect(total(p)).toHaveAttribute('data-total', '50')
  await expect(p.locator('.nl-breakdown')).toContainText('影像')
  const backup = decodeFile(await file(p))
  expect(backup.combos).toBe(2)
  expect(backup.entries).toBe(3)
})
