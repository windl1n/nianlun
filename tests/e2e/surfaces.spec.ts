import {
  test,
  expect,
  act,
  nav,
  boot,
  restoreJSON,
  dialog,
  submit,
  createPiano,
  record,
  demo,
} from './fixtures'
import { activities, entry, fixture } from '../support/journal'
import { exportFile, initialRows } from '../../src/domain/backup'
import { plus } from '../../src/domain/calendar'
import type { Locator, Page } from '@playwright/test'

test('默认分类改名后再建未分类活动，不覆盖原名称和归属', async ({ page: p }) => {
  await boot(p)
  await createPiano(p)
  await record(p, 20)
  await nav(p, 'activities')
  await p.getByLabel('编辑分类 未分类').click()
  await dialog(p).locator('[name=catTitle]').fill('演奏')
  await submit(p)
  await act(p, 'new').click()
  await dialog(p).locator('[name=name]').fill('随笔')
  await submit(p)
  await expect(p.getByLabel('编辑分类 未分类')).toBeVisible()
  await expect(p.getByLabel('编辑分类 演奏')).toBeVisible()
  await nav(p, 'home')
  await expect(p.locator('.nl-entry')).toContainText('演奏')
})
const overflow = async (p: Page) => {
  expect(
    await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(1)
  const clipped = await p
    .locator('dialog[open],.nl-bar,.nl-main,.nl-forest,.nl-grid,.nl-setting,.nl-ring-box,.nl-stat-prefs')
    .evaluateAll((nodes) =>
      nodes
        .filter((n) => n.clientWidth && n.scrollWidth > n.clientWidth + 2)
        .map((n) => n.className + ' ' + n.clientWidth + '/' + n.scrollWidth),
    )
  expect(clipped).toEqual([])
}
const shot = async (p: Page, name: string) => {
  if (process.env.NIANLUN_REVIEW)
    await p.screenshot({ path: 'artifacts/review/' + name + '.png', animations: 'disabled' })
}
test('窄屏进度放在活动名下，跟随日期与修正，不改变周表行高', async ({ page: p }) => {
  await boot(p)
  const rows = fixture([
    entry('before', { a: 't', date: '2026-12-09', pos: 4 }),
    entry('now', { a: 't', pos: 8, note: '片尾曲' }),
    { kind: 'correction', id: 'fix', a: 't', date: '2026-12-10', round: 'first', ord: 2, pos: 6 },
  ])
  await restoreJSON(p, exportFile(rows))
  await nav(p, 'home')
  const tracked = act(p, 'detail:t')
  const label = tracked.locator('small')
  await expect(label).toBeHidden()
  await expect(p.locator('.nl-progress-row')).toContainText('8 / 12 集')
  for (const width of [824, 390, 360, 320]) {
    await p.setViewportSize({ width, height: 740 })
    await expect(label).toBeVisible()
    await expect(label).toHaveText('8/12 集')
    await expect(act(p, 'detail:p').locator('small,.nl-meter')).toHaveCount(0)
    const heights = await p
      .locator('.nl-activity-name')
      .evaluateAll((nodes) => nodes.map((n) => n.parentElement!.clientHeight))
    expect(new Set(heights).size).toBe(1)
    expect(await label.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
    await overflow(p)
  }
  await expect(act(p, 'edit:now')).toContainText('第 8 集 · 片尾曲')
  await act(p, 'focus:2026-12-10').click()
  await expect(label).toHaveText('6/12 集')
  await expect(tracked.locator('.nl-meter span')).toHaveAttribute('style', /width: 50%/)
  await act(p, 'focus:2026-12-09').click()
  await expect(label).toHaveText('4/12 集')
  await act(p, 'grouping').click()
  await expect(act(p, 'group:anime').locator('.nl-meter')).toHaveCount(0)
  await expect(label).toHaveText('4/12 集')
  await act(p, 'week:0').click()
  await expect(label).toHaveText('8/12 集')
})

test('分类下的长标题不挤掉进度单位，无总量时只显示位置', async ({ page: p }) => {
  await boot(p)
  const rows = initialRows(
    [
      ...activities.map((a) => {
        if (a.kind !== 'activity') return a
        return a.id === 'p'
          ? { ...a, name: '每周练习与视奏曲目整理', unit: '首' }
          : { ...a, name: '阅读一本很厚的书和它的笔记', total: 360, unit: '页' }
      }),
      entry('music', { pos: 131 }),
      entry('book', { a: 't', pos: 126 }),
    ],
    'device',
  )
  await restoreJSON(p, exportFile(rows))
  await nav(p, 'home')
  await act(p, 'grouping').click()
  const music = act(p, 'detail:p')
  const book = act(p, 'detail:t')
  for (const width of [320, 370, 390, 641]) {
    await p.setViewportSize({ width, height: 740 })
    await expect(music.locator('small')).toHaveText('131 首')
    await expect(music.locator('.nl-meter')).toHaveCount(0)
    await expect(book.locator('small')).toHaveText('126/360 页')
    await expect(book.locator('.nl-meter')).toBeVisible()
    await expect(book).toHaveAttribute('aria-description', '进度 126 / 360 页')
    const labels = p.locator('.sub .nl-week-activity small')
    await expect(labels).toHaveCount(2)
    expect(await labels.evaluateAll((els) => els.every((el) => el.scrollWidth <= el.clientWidth))).toBe(
      true,
    )
    await overflow(p)
  }
})

test('方块只渲染当前一组，翻组保留进度，长页码和自定义单位在窄屏不溢出', async ({ page: p }) => {
  await p.setViewportSize({ width: 320, height: 640 })
  await boot(p)
  await act(p, 'quick').click()
  await dialog(p).locator('[name=name]').fill('长篇小说')
  await dialog(p).locator('[name=unit]').fill('阅读章节')
  await dialog(p).locator('[name=total]').fill('999999999')
  await submit(p)
  const pos = p.locator('#nl-pos')
  await pos.fill('126')
  await dialog(p).getByText('方块', { exact: true }).click()
  const blocks = dialog(p).getByRole('group', { name: '点选进度' })
  await expect(blocks.getByRole('button')).toHaveCount(14)
  await expect(blocks.getByLabel('第 126 阅读章节')).toHaveAttribute('aria-pressed', 'true')
  await dialog(p).getByLabel('下一组进度').click()
  await expect(pos).toHaveValue('126')
  await blocks.getByLabel('第 130 阅读章节').click()
  await expect(pos).toHaveValue('130')
  await pos.fill('999999999')
  await expect(dialog(p).getByLabel('下一组进度')).toBeDisabled()
  await expect(blocks.getByLabel('第 999999999 阅读章节')).toHaveAttribute('aria-pressed', 'true')
  await overflow(p)
  await dialog(p).getByText('滑块', { exact: true }).click()
  await expect(dialog(p).getByRole('slider')).toHaveValue('999999999')
  await overflow(p)
})

test('矮横屏可以同时看到双滚轮、进度、备注和保存', async ({ page: p }) => {
  await p.setViewportSize({ width: 568, height: 320 })
  await boot(p)
  await act(p, 'quick').click()
  await dialog(p).locator('[name=name]').fill('阅读')
  await dialog(p).locator('[name=unit]').fill('页')
  await dialog(p).locator('[name=eff]').check()
  await submit(p)
  for (const mode of ['滑块', '方块']) {
    await dialog(p).getByRole('button', { name: mode }).click()
    for (const selector of ['.nl-dials', '#nl-pos', '[name=note]', '#nl-save-entry']) {
      await expect(dialog(p).locator(selector)).toBeInViewport({ ratio: 0.99 })
    }
    await overflow(p)
  }
  await shot(p, '568-landscape')
  await dialog(p).getByLabel('第 13 页').click()
  await expect(act(p, 'entry:done')).toHaveAttribute('aria-pressed', 'false')
  await p.setViewportSize({ width: 320, height: 568 })
  await expect(dialog(p).locator('#nl-pos')).toHaveValue('13')
  await expect(p.locator('#nl-save-entry')).toBeInViewport({ ratio: 0.99 })
  await record(p, 20, '旋转')
  await expect(p.locator('.nl-entry')).toContainText('旋转')
})
test('矮窗口的周表七个格可直接点击，记一笔与设置入口独立', async ({ page: p }) => {
  await p.setViewportSize({ width: 592, height: 336 })
  await boot(p)
  await createPiano(p)
  await record(p, 20)
  await p.clock.fastForward(7000)
  for (const [width, height] of [
    [592, 336],
    [568, 320],
    [480, 320],
    [320, 480],
    [640, 520],
  ]) {
    await p.setViewportSize({ width, height })
    await expect(p.locator('.nl-fab')).toBeHidden()
    await expect(p.locator('.nl-head-add')).toBeInViewport({ ratio: 1 })
    await expect(p.locator('nav')).toBeInViewport({ ratio: 1 })
    await overflow(p)
    await shot(p, 'compact-' + width + 'x' + height)
    const cells = p.locator('.nl-cell')
    await expect(cells).toHaveCount(7)
    const covered = await cells.evaluateAll((nodes) =>
      nodes
        .filter((node) => {
          const b = node.getBoundingClientRect()
          return !node.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2))
        })
        .map((node) => node.getAttribute('data-act')),
    )
    expect(covered, width + '×' + height).toEqual([])
    await cells.nth(2).click()
    await expect(dialog(p).locator('[name=date]')).toHaveValue('2026-12-09')
    await act(p, 'close').click()
    await act(p, 'quick').click()
    await expect(dialog(p)).toBeVisible()
    await act(p, 'close').click()
    await nav(p, 'settings')
    await nav(p, 'home')
  }
})
async function checkFloatingButton(p: Page) {
  const button = p.locator('.nl-fab')
  await expect(button).toHaveCSS('opacity', '1')
  await expect(button).toBeInViewport({ ratio: 1 })
  const frame = await button.evaluate((el) => {
    const b = el.getBoundingClientRect()
    const app = el.closest('.nl-app')!.getBoundingClientRect()
    const root = document.querySelector('#treediary')!.getBoundingClientRect()
    const bar = document.querySelector('nav')!
    const n = bar.getBoundingClientRect()
    const tabs = Array.from(bar.querySelectorAll('button')).filter((t) => t.getClientRects().length)
    const canTap = (node: Element) => {
      const rect = node.getBoundingClientRect()
      return node.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2))
    }
    return {
      centered: Math.abs(b.left + b.width / 2 - (n.left + n.width / 2)) < 1,
      size: [Math.round(b.width), Math.round(b.height)],
      gap: Math.round(n.top - b.bottom),
      navHeight: Math.round(n.height - parseFloat(getComputedStyle(bar).paddingBottom)),
      tabs: tabs.length,
      aligned: tabs.every((t) => Math.abs(t.getBoundingClientRect().top - n.top) <= 1),
      hitTargets: [el, ...tabs].every(canTap),
      fullScrollArea: Math.abs(app.bottom - root.bottom) < 1 && Math.abs(n.bottom - root.bottom) < 1,
    }
  })
  expect(frame).toEqual({
    centered: true,
    size: [54, 54],
    gap: 14,
    navHeight: 65,
    tabs: 3,
    aligned: true,
    hitTargets: true,
    fullScrollArea: true,
  })
}
test('长周表与流水滚动停下时，加号悬浮在等高的三个导航入口上方', async ({ page: p }) => {
  await boot(p)
  await demo(p)
  for (const [width, height] of [
    [320, 568],
    [320, 640],
    [360, 568],
    [375, 630],
    [390, 780],
    [640, 760],
  ]) {
    await p.setViewportSize({ width, height })
    for (const distance of [0, 82, 250, 900]) {
      // A scrollTop assignment can return before the browser dispatches scroll.
      // Wait for the event before checking that the floating action came back.
      await p.locator('.nl-app').evaluate(async (el, d) => {
        const before = el.scrollTop
        el.scrollTop = d
        if (before !== el.scrollTop)
          await new Promise<void>((resolve) =>
            el.addEventListener('scroll', () => resolve(), { once: true }),
          )
      }, distance)
      await p.clock.fastForward(350)
      await expect(p.locator('.nl-app')).not.toHaveClass(/nl-scrolling/)
      await checkFloatingButton(p)
    }
    const homeBar = await p.locator('nav').boundingBox()
    await nav(p, 'activities')
    await expect(p.locator('.nl-act-row').first()).toBeVisible()
    await expect(p.locator('.nl-fab')).toHaveCount(0)
    expect(await p.locator('nav').boundingBox()).toEqual(homeBar)
    await nav(p, 'home')
  }
})
test('小屏空白手记和两笔后的末行文字不被居中加号遮住', async ({ page: p }) => {
  await boot(p)
  const sizes = [
    [260, 535],
    [260, 563],
    [280, 568],
    [320, 568],
    [320, 640],
    [360, 568],
    [375, 630],
    [360, 708],
    [392, 735],
    [390, 780],
  ]
  async function check(selector: string, label: string) {
    for (const [width, height] of sizes) {
      await p.setViewportSize({ width, height })
      const fab = p.locator('.nl-fab')
      await checkFloatingButton(p)
      const box = (await fab.boundingBox())!
      const blocked = await p.locator(selector).evaluateAll((targets, box) => {
        const collisions = []
        for (const el of targets) {
          const range = document.createRange()
          range.selectNodeContents(el)
          for (const r of range.getClientRects()) {
            if (
              r.width &&
              r.height &&
              r.left < box.x + box.width &&
              r.right > box.x &&
              r.top < box.y + box.height &&
              r.bottom > box.y
            )
              collisions.push(el.textContent)
          }
        }
        return collisions
      }, box)
      expect(blocked, width + '×' + height + ' ' + label).toEqual([])
      if (label === 'empty') await expect(p.getByText('先看看示例手记')).toBeInViewport({ ratio: 1 })
      if (width >= 320) await shot(p, label + '-' + width + 'x' + height)
    }
  }
  await check('.nl-first > button, .nl-first > span', 'empty')
  await createPiano(p)
  await record(p, 20, '第一笔')
  await p.locator('.nl-cell.chosen').click()
  await record(p, 20, '第二笔')
  await p.clock.fastForward(7000)
  await expect(p.locator('.nl-note.up')).toHaveCount(0)
  await check('.nl-stream-end', 'two')
})

for (const [width, height, color] of [
  [320, 640, 'dark'],
  [360, 780, 'light'],
  [390, 844, 'dark'],
  [640, 760, 'light'],
  [768, 1024, 'dark'],
  [1024, 780, 'light'],
  [1440, 980, 'dark'],
] as const) {
  test('界面巡检 ' + width + 'px ' + color, async ({ page: p }) => {
    const save = (name: string) => shot(p, width + '-' + color + '-' + name)
    await p.setViewportSize({ width, height })
    await p.emulateMedia({ colorScheme: color })
    await boot(p)
    await overflow(p)
    await save('first')
    await expect(p.locator('nav button:visible')).toHaveText(
      width <= 640 ? ['记录', '活动', '年轮'] : ['记录', '活动', '年轮', '设置'],
    )
    if (width <= 640) {
      await expect(p.locator('.nl-cog')).toBeVisible()
      await expect(p.locator('.nl-fab')).toBeVisible()
      await expect(p.locator('.nl-fab')).toBeInViewport({ ratio: 1 })
      await expect(p.locator('nav')).toBeInViewport({ ratio: 1 })
    }
    await demo(p)
    if (process.env.NIANLUN_REVIEW) {
      await p.clock.fastForward(3000)
      await expect(p.locator('.nl-note.up')).toHaveCount(0)
    }
    await overflow(p)
    await save('home')
    await p.locator('.nl-cell.chosen').first().click()
    await overflow(p)
    await save('entry')
    await p.keyboard.press('Escape')
    await expect(dialog(p)).toHaveCount(0)
    await nav(p, 'activities')
    await overflow(p)
    await save('activities')
    await act(p, 'new').click()
    await overflow(p)
    await save('new')
    await p.keyboard.press('Escape')
    await nav(p, 'ring')
    for (const mode of ['month', 'stack', 'year', 'years']) {
      await act(p, 'mode:' + mode).click()
      await expect(p.locator('#nl-stats-graph')).toBeVisible()
      await overflow(p)
      await save(mode)
    }
    await nav(p, 'settings')
    await overflow(p)
    await save('settings')
    await nav(p, 'home')
    if (width === 1440) {
      await act(p, 'sim').click()
      await checkFloatingButton(p)
      await expect(p.locator('nav button:visible')).toHaveCount(3)
      await save('preview')
      await act(p, 'sim').click()
      await expect(p.locator('nav button:visible')).toHaveCount(4)
    }
  })
}
test.describe('移动触摸', () => {
  test.use({ viewport: { width: 375, height: 740 }, hasTouch: true, isMobile: true })
  test('底部安全区变化时只增加底栏留白，加号与导航保持间距', async ({ page: p }) => {
    await boot(p)
    const cdp = await p.context().newCDPSession(p)
    const bar = p.locator('nav')
    for (const bottom of [0, 34, 16, 0]) {
      await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { bottom } })
      await expect(bar).toHaveCSS('padding-bottom', bottom + 'px')
      await checkFloatingButton(p)
    }
  })
  test('手指翻阅时加号消隐，加载 39 天流水跨周无重复，停下可直接补记', async ({ page: p }) => {
    await boot(p)
    const dates = Array.from({ length: 39 }, (_, i) => plus('2026-12-13', -i))
    await restoreJSON(p, exportFile(fixture(dates.map((date, i) => entry('item' + i, { date })))))
    await nav(p, 'home')
    const plusBtn = p.locator('.nl-fab')
    await checkFloatingButton(p)
    const cdp = await p.context().newCDPSession(p)
    const scroller = p.locator('.nl-app')
    const groups = p.locator('.nl-day-group')
    await expect(groups).toHaveCount(10)
    // The native status bar, navigation and WebView height vary across devices.
    // Only start inside the visible stream, above the fixed action and navigation.
    const { x, startY, endY } = await p.locator('.nl-stream').evaluate((stream) => {
      const area = stream.getBoundingClientRect()
      const viewport = stream.closest('.nl-app')!.getBoundingClientRect()
      const header = document.querySelector('.nl-top')!.getBoundingClientRect()
      const x = Math.round(area.left + area.width * 0.38)
      const fab = document.querySelector('.nl-fab')!.getBoundingClientRect()
      const startY = Math.floor(Math.min(viewport.bottom, area.bottom, fab.top) - 12)
      const endY = Math.ceil(header.bottom + 70)
      if (!stream.contains(document.elementFromPoint(x, startY)) || startY - endY < 100)
        throw Error(`No visible stream to swipe at ${x},${startY}`)
      return { x, startY, endY }
    })
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', y = 0) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: y ? [{ x, y }] : [] })
    async function tap(target: Locator) {
      if (process.env.NIANLUN_TEST_AVD !== '1') return target.tap()
      // WebView is attached via CDP, not a Playwright-created hasTouch context.
      // Dispatch the same touch sequence as the swipe above at the actual center.
      await expect(target).toBeVisible()
      await target.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'center' }))
      const box = await target.boundingBox()
      if (!box) throw Error('Touch target unavailable')
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }],
      })
      await touch('touchEnd')
    }
    const initialTop = await scroller.evaluate((el) => el.scrollTop)
    await touch('touchStart', startY)
    try {
      for (let i = 1; i <= 9; i++)
        await touch('touchMove', Math.round(startY + ((endY - startY) * i) / 9))
      await expect(plusBtn).toHaveCSS('pointer-events', 'none')
      await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBeGreaterThan(initialTop + 40)
    } finally {
      await touch('touchEnd')
    }
    await expect(plusBtn).toHaveCSS('opacity', '1')
    for (let i = 0; i < 3; i++) {
      const before = await groups.count()
      if (before === dates.length) break
      await p.locator('.nl-stream-end').scrollIntoViewIfNeeded()
      await expect.poll(() => groups.count()).toBeGreaterThan(before)
    }
    await expect(groups).toHaveCount(dates.length)
    expect(await groups.evaluateAll((xs) => xs.map((x) => x.getAttribute('data-stream-date')))).toEqual(
      dates,
    )
    await expect(p.locator('.nl-old-week')).toHaveCount(5)
    await expect(p.locator('.nl-entry')).toHaveCount(39)
    // At the end even the last item must scroll completely above the button.
    await scroller.evaluate((el) => (el.scrollTop = el.scrollHeight))
    await expect
      .poll(() =>
        p
          .locator('.nl-stream-end')
          .evaluate(
            (end) =>
              end.getBoundingClientRect().bottom <=
              document.querySelector('.nl-fab')!.getBoundingClientRect().top,
          ),
      )
      .toBe(true)
    await checkFloatingButton(p)
    await tap(plusBtn)
    await expect(dialog(p)).toBeVisible()
    await p.keyboard.press('Escape')
    await tap(act(p, 'week:-1'))
    await expect(groups.first()).toHaveAttribute('data-stream-date', '2026-12-06')
    await tap(act(p, 'focus:2026-12-03'))
    await expect(groups.first()).toHaveAttribute('data-stream-date', '2026-12-03')
  })
})
