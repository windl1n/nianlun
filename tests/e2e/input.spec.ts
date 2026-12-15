import { setTimeout as delay } from 'node:timers/promises'
import { test, expect, boot, nav, act, dialog, createPiano, submit, sum } from './fixtures'
import type { Page } from '@playwright/test'
import { fmt } from '../../src/domain/journal'

const wheel = (p: Page, which: 'eff' | 'min') => p.locator('[data-wheel=' + which + '] .nl-scroll')
test.describe('滚轮触摸', () => {
  test.use({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true })
  test('快速上划可跨过一格，停稳后时长和保存按钮一致', async ({ page: p }) => {
    await boot(p)
    await createPiano(p)
    const time = wheel(p, 'min')
    const box = await time.boundingBox()
    if (!box) throw Error('Wheel not visible')
    const session = await p.context().newCDPSession(p)
    for (let i = 0; i <= 6; i++) {
      await session.send('Input.dispatchTouchEvent', {
        type: i ? 'touchMove' : 'touchStart',
        touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height - 8 - i * 22 }],
      })
      await delay(12)
    }
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await expect
      .poll(async () => {
        const top = await time.evaluate((e) => e.scrollTop)
        await delay(160)
        return time.evaluate((e, old) => old === e.scrollTop && old >= (e.clientHeight * 2) / 3, top)
      })
      .toBe(true)
    const min = Number(await time.locator('.sel').textContent())
    expect(min).toBeGreaterThanOrEqual(30)
    await expect(p.locator('#nl-save-entry')).toHaveText('记录 ' + min + ' 分钟')
    await submit(p)
    await expect(p.locator('.nl-entry')).toHaveAttribute('aria-label', '编辑 练琴 ' + fmt(min))
  })
  test('手势移动时长和有效度滚轮，新一笔只沿用时长', async ({ page: p }) => {
    await boot(p)
    await createPiano(p, true)
    const cdp = await p.context().newCDPSession(p)
    async function swipe(which: 'min' | 'eff', direction: 1 | -1) {
      const el = wheel(p, which)
      await expect(el).toBeInViewport({ ratio: 0.98 })
      const box = await el.boundingBox()
      if (!box) throw Error('Wheel not visible')
      // A slow, single-notch drag followed by a brief hold, without a fling.
      for (let i = 0; i <= 8; i++) {
        await cdp.send('Input.dispatchTouchEvent', {
          type: i ? 'touchMove' : 'touchStart',
          touchPoints: [
            { x: box.x + box.width / 2, y: box.y + box.height / 2 + (32 - i * 8) * direction },
          ],
        })
        await delay(36)
      }
      await delay(140)
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      await expect
        .poll(() =>
          el.evaluate((scroller) => {
            const selected = scroller.querySelector('.sel')!.getBoundingClientRect()
            const bounds = scroller.getBoundingClientRect()
            return Math.abs((selected.top + selected.bottom - bounds.top - bounds.bottom) / 2)
          }),
        )
        .toBeLessThan(1)
    }
    await expect(wheel(p, 'min').locator('.sel')).toHaveText('10')
    await swipe('min', 1)
    await expect(wheel(p, 'min').locator('.sel')).toHaveText('20')
    await swipe('eff', -1)
    await expect(wheel(p, 'eff').locator('.sel')).toHaveText('0.9')
    await expect(dialog(p).locator('#nl-save-entry')).toHaveText('记录 20 分钟')
    await submit(p)
    await expect(sum(p)).toHaveText('20')
    await p.locator('.nl-cell.chosen').click()
    await expect(wheel(p, 'min').locator('.sel')).toHaveText('20')
    await expect(wheel(p, 'eff').locator('.sel')).toHaveText('1.0')
    await submit(p)
    await nav(p, 'ring')
    await act(p, 'weight:e').click()
    await expect(p.locator('.nl-fraction')).toHaveAttribute('data-total', '38')
  })
})
test('小幅触控板位移可累计，鼠标拖动连续跟手，快速滚动停在预期刻度', async ({ page: p }) => {
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  await boot(p)
  await createPiano(p)
  const time = wheel(p, 'min')
  const selected = time.locator('.sel')
  const row = await time.evaluate((el) => el.clientHeight / 3)
  await time.evaluate((el) => {
    for (let i = 0; i < 22; i++)
      el.dispatchEvent(new WheelEvent('wheel', { deltaY: 5, cancelable: true }))
  })
  await expect(selected).toHaveText('20')
  await expect.poll(() => time.evaluate((el) => el.scrollTop)).toBe(row)
  const box = await selected.boundingBox()
  if (!box) throw Error('Wheel not visible')
  const x = box.x + box.width / 2,
    y = box.y + box.height / 2
  await p.mouse.move(x, y)
  await p.mouse.down()
  await p.mouse.move(x, y - row / 3, { steps: 4 })
  const partial = await time.evaluate((el) => el.scrollTop)
  expect(partial).toBeGreaterThan(row + 4)
  expect(partial).toBeLessThan(row * 1.5)
  await p.mouse.move(x, y - row * 1.8, { steps: 7 })
  await p.mouse.up()
  await expect.poll(() => time.evaluate((el) => el.scrollTop)).toBe(3 * row)
  await expect(selected).toHaveText('40')
  await time.evaluate((el) => {
    for (let i = 0; i < 6; i++)
      el.dispatchEvent(new WheelEvent('wheel', { deltaY: 120, cancelable: true }))
  })
  await expect.poll(() => time.evaluate((el) => el.scrollTop)).toBe(9 * row)
  await expect(selected).toHaveText('100')
  await submit(p)
  await expect(sum(p)).toHaveText('100')
})
test('鼠标滚动、拖动和键盘调整时长，边界选中值与保存一致', async ({ page: p }) => {
  await boot(p)
  await createPiano(p, true)
  const time = wheel(p, 'min')
  const sel = time.locator('button[aria-pressed=true]')
  await sel.hover()
  await p.mouse.wheel(0, 120)
  await expect(sel).toHaveText('20')
  const box = await sel.boundingBox()
  if (!box) throw Error('Wheel not visible')
  await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await p.mouse.down()
  await p.mouse.move(box.x + box.width / 2, box.y - box.height / 2, { steps: 8 })
  await p.mouse.up()
  await expect(sel).toHaveText('30')
  await sel.press('End')
  await expect(sel).toHaveText('1440')
  await sel.press('ArrowDown')
  await expect(sel).toHaveText('1440')
  await sel.press('Home')
  await expect(sel).toHaveText('10')
  await sel.press('ArrowUp')
  await expect(sel).toHaveText('10')
  await sel.press('ArrowDown')
  await expect(sel).toHaveText('20')
  await expect(sel).toBeFocused()
  await submit(p)
  await expect(sum(p)).toHaveText('20')
})
