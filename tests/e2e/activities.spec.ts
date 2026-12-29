import { test, expect, act, boot, nav, dialog, submit, file, restoreJSON } from './fixtures'
import { decodeFile, exportFile } from '../../src/domain/backup'
import { Journal } from '../../src/domain/journal'
import { fixture } from '../support/journal'

test.use({ viewport: { width: 360, height: 740 } })
test('置顶拖动及箭头调整，周矩阵、分类和备份保留顺序', async ({ page: p }) => {
  await boot(p)
  const db = new Journal(fixture())
  await restoreJSON(p, exportFile(fixture([{ ...db.activity('p'), id: 'z', name: '吉他' }])))
  await nav(p, 'activities')
  await p.getByText('管理置顶').click()
  const rows = dialog(p).locator('[data-pin-index]')
  await rows.first().locator('.handle').dragTo(rows.last())
  await expect(rows.last()).toContainText('练琴')
  await p.getByLabel('上移吉他').click()
  await expect(rows.first()).toContainText('吉他')
  await submit(p)
  await expect(p.locator('#activity-group-music .nl-act-body').first()).toContainText('吉他')
  await nav(p, 'home')
  await p.reload()
  await expect(p.locator('.nl-activity-name')).toHaveText(['吉他', /灵能百分百/, '练琴'])
  await act(p, 'grouping').click()
  await expect(p.locator('.nl-activity-name')).toHaveText(['动画', /灵能百分百/, '音乐', '吉他', '练琴'])
  const saved = new Journal(decodeFile(await file(p)).rows)
  expect(saved.activity('z').pinOrder).toBe(1)
  expect(saved.activity('p').order).toBeUndefined()
  await nav(p, 'activities')
  for (const pin of [false, true]) {
    await act(p, 'detail:z').click()
    await dialog(p).getByText('编辑活动').click()
    await dialog(p).locator('[name=pin]').setChecked(pin)
    await submit(p)
    await dialog(p).getByLabel('关闭').click()
    await expect(p.locator('#activity-group-music .nl-act-body').first()).toContainText('练琴')
  }
  await p.getByText('管理置顶').click()
  await expect(rows.last()).toContainText('吉他')
})

test('分类和活动分批展示，搜索恢复折叠，新分类自动定位', async ({ page: p }) => {
  await boot(p)
  const db = new Journal(fixture())
  await restoreJSON(
    p,
    exportFile(
      fixture([
        ...Array.from({ length: 11 }, (_, i) => ({
          ...db.activity('p'),
          id: 'p' + i,
          name: '练习' + i,
          pin: false,
        })),
        ...Array.from({ length: 10 }, (_, i) => ({
          ...db.category('music'),
          id: 'z' + i,
          name: '其他' + i,
        })),
      ]),
    ),
  )
  await nav(p, 'activities')
  const music = p.locator('#activity-group-music')
  const items = music.locator('.nl-act-row')
  await expect(items).toHaveCount(5)
  await music.getByText(/再显示/).click()
  await expect(items).toHaveCount(10)
  await music.locator('.nl-cat-title').click()
  await expect(items).toHaveCount(0)
  await p.locator('#nl-act-search').fill('音乐')
  await expect(items).toHaveCount(12)
  await p.locator('#nl-act-search').fill('')
  await expect(items).toHaveCount(0)
  await music.locator('.nl-cat-title').click()
  await expect(items).toHaveCount(10)
  await music.getByText(/收起至/).click()
  await expect(items).toHaveCount(5)
  await p.getByText('全部收起').click()
  await p.reload()
  await expect(music.locator('.nl-cat-title')).toHaveAttribute('aria-expanded', 'false')
  await act(p, 'tab:all').click()
  await expect(p.locator('.nl-act-box')).toHaveCount(10)
  await p.getByText(/加载更多分类/).click()
  await expect(p.locator('.nl-act-box')).toHaveCount(12)
  await act(p, 'tab:active').click()
  await act(p, 'cat-new').click()
  await dialog(p).locator('[name=catTitle]').fill('新分类')
  await submit(p)
  await expect(act(p, 'tab:all')).toHaveAttribute('aria-pressed', 'true')
  await expect(p.getByText('添加第一项活动')).toBeInViewport()
  await expect(p.getByLabel('编辑分类 新分类')).toBeInViewport()
})

test.describe('移动触摸排序', () => {
  test.use({ hasTouch: true, isMobile: true })
  test('首批展示全部置顶，触摸拖动取消后保留原顺序', async ({ page: p }) => {
    await boot(p)
    const db = new Journal(fixture())
    await restoreJSON(
      p,
      exportFile(
        fixture(
          Array.from({ length: 5 }, (_, i) => ({ ...db.activity('p'), id: 'p' + i, name: '练习' + i })),
        ),
      ),
    )
    await nav(p, 'activities')
    await expect(p.locator('#activity-group-music .nl-act-row')).toHaveCount(6)
    await p.getByText('管理置顶').click()
    const handles = dialog(p).locator('.handle')
    const cdp = await p.context().newCDPSession(p)
    for (const i of [0, 1, 2]) {
      const box = await handles.nth(i).boundingBox()
      if (!box) throw Error('未找到拖动手柄')
      await cdp.send('Input.dispatchTouchEvent', {
        type: i ? 'touchMove' : 'touchStart',
        touchPoints: [{ x: box.x + 16, y: box.y + 20 }],
      })
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await expect(dialog(p).locator('[data-pin-index]').nth(2)).toContainText('练琴')
    await dialog(p).getByLabel('关闭').click()
    await expect(p.locator('#activity-group-music .nl-act-body').first()).toContainText('练琴')
  })
})
