import { expect } from '@playwright/test'
import { setTimeout as delay } from 'node:timers/promises'
import { webView, act, back, cold, shot, shell } from './device.mjs'
import assert from 'node:assert/strict'

const sum = (p) => p.locator('.nl-table-row.foot .nl-sum')
const keyboard = shell('settings', 'get', 'secure', 'show_ime_with_hard_keyboard')
const airplane = shell('settings', 'get', 'global', 'airplane_mode_on')
const wifi = shell('settings', 'get', 'global', 'wifi_on')
try {
  shell('settings', 'put', 'secure', 'show_ime_with_hard_keyboard', '1')
  shell('cmd', 'connectivity', 'airplane-mode', 'enable')
  shell('svc', 'wifi', 'disable')
  const disconnected = () => /Active default network: none/i.test(shell('dumpsys', 'connectivity'))
  await expect.poll(disconnected).toBe(true)
  cold()
  await webView(async (p) => {
    await expect.poll(() => p.evaluate(() => navigator.onLine)).toBe(false)
    await expect(p.locator('nav')).toBeInViewport({ ratio: 1 })
    await expect(p.locator('.nl-fab')).toBeInViewport({ ratio: 1 })
    await delay(750)
    const insets = await p.evaluate(() => {
      const probe = document.createElement('div')
      probe.style.padding = 'env(safe-area-inset-top) 0 env(safe-area-inset-bottom)'
      document.body.appendChild(probe)
      const top = parseFloat(getComputedStyle(probe).paddingTop)
      const bottom = parseFloat(getComputedStyle(probe).paddingBottom)
      probe.remove()
      const mark = document.querySelector('.nl-mark').getBoundingClientRect()
      const nav = document.querySelector('nav button').getBoundingClientRect()
      return {
        top,
        bottom,
        logo: mark.top,
        navigation: nav.bottom,
        height: innerHeight,
        reserved: screen.height - innerHeight,
      }
    })
    console.log('System insets and controls', JSON.stringify(insets))
    assert.ok(insets.logo >= insets.top, 'Logo overlaps the status bar')
    assert.ok(
      insets.navigation <= insets.height - insets.bottom + 1,
      'Navigation overlaps system controls',
    )
    assert.ok(insets.reserved + insets.top + insets.bottom >= 24, 'No system insets on the QA image')
    shot('home')
    const count = await p.locator('.nl-entry').count()
    assert.ok(
      count === 0 ||
        (count <= 2 &&
          (await p.locator('.nl-entry').allTextContents()).every(
            (t) => t.includes('练琴') && t.includes('音阶'),
          )),
      'Expected blank or resumable test journal',
    )
    if (!count) {
      await p.locator('.nl-fab').click()
      const name = p.locator('[name=name]')
      await name.click()
      await name.fill('练琴')
      await delay(650)
      shot('keyboard')
      const ime = /mInputShown=true|mIsInputViewShown=true/.test(shell('dumpsys', 'input_method'))
      console.log('Android keyboard visible:', ime)
      if (ime) back()
      await p.locator('input[name=eff]').check()
      await p.locator('dialog [type=submit]').click()
    }
    for (let i = count; i < 2; i++) {
      if (i) await p.locator('.nl-cell.chosen').click()
      await p.getByRole('button', { name: '20分钟', exact: true }).click()
      await p.locator('[name=note]').fill('音阶 ' + (i + 1))
      await expect(p.locator('#nl-save-entry')).toHaveText('记录 20 分钟')
      if (!i) {
        await delay(600)
        shot('entry')
      }
      await p.locator('#nl-save-entry').click()
      await expect(sum(p)).toHaveText(String((i + 1) * 20))
    }
    console.log('Offline before force-stop:', await sum(p).innerText())
  })
  cold()
  await webView(async (p) => {
    await expect(sum(p)).toHaveText('40')
    await expect(p.locator('.nl-entry')).toHaveCount(2)
    await expect(p.locator('.nl-stream')).toContainText('音阶 1')
    await expect(p.locator('.nl-stream')).toContainText('音阶 2')
    assert.equal(disconnected(), true)
    assert.equal(await p.evaluate(() => navigator.onLine), false)
    console.log('Two rows and notes survived offline cold restart')
    await delay(750)
    shot('forty')
    await p.locator('.nl-cell.chosen').click()
    await expect(p.locator('dialog[open]')).toBeVisible()
    back()
    await expect(p.locator('dialog[open]')).toHaveCount(0)
    await act(p, 'page:ring').click()
    await expect(p.locator('#nl-stats-graph')).toBeVisible()
    for (const mode of ['month', 'stack', 'year', 'years']) {
      await act(p, 'mode:' + mode).click()
      await expect(p.locator('.nl-fraction')).toHaveAttribute('data-total', '40')
      await delay(250)
      shot('ring-' + mode)
    }
    back()
    await expect(sum(p)).toHaveText('40')
    await p.locator('.nl-app').evaluate((e) => (e.scrollTop = e.scrollHeight))
    await delay(750)
    await expect(p.locator('nav')).toBeInViewport({ ratio: 1 })
    await expect(p.locator('.nl-fab')).toBeInViewport({ ratio: 1 })
    shot('scroll')
    console.log('Back navigation, four views and fixed controls verified')
  })
} finally {
  shell('cmd', 'connectivity', 'airplane-mode', airplane === '1' ? 'enable' : 'disable')
  shell('svc', 'wifi', wifi === '1' ? 'enable' : 'disable')
  if (keyboard === 'null') shell('settings', 'delete', 'secure', 'show_ime_with_hard_keyboard')
  else shell('settings', 'put', 'secure', 'show_ime_with_hard_keyboard', keyboard)
}
