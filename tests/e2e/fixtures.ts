import { test as base, expect, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
export { expect }
export const test = base.extend<{ errors: string[] }>({
  errors: [
    async ({ page }, use) => {
      const errors: string[] = []
      page.on('pageerror', (error) => errors.push(error.message))
      page.on('console', (m) => {
        if (m.type() === 'error' && !m.text().includes('Failed to load resource')) errors.push(m.text())
      })
      await use(errors)
      expect(errors).toEqual([])
    },
    { auto: true },
  ],
})
export const act = (p: Page, a: string) => p.locator('[data-act="' + a + '"]:visible').first()
export const nav = async (p: Page, a: string) => act(p, 'page:' + a).click()
export const dialog = (p: Page) => p.locator('dialog[open]').last()
export const submit = async (p: Page) => dialog(p).locator('[type=submit]').click()
export async function boot(p: Page, day = '2026-12-13T15:00:00+08:00') {
  await p.clock.install({ time: new Date(day) })
  await p.goto(process.env.NIANLUN_TEST_URL!)
  await expect(p.locator('.nl-week')).toBeVisible()
}
export async function createPiano(p: Page, eff = false) {
  await act(p, 'quick').click()
  await dialog(p).locator('[name=name]').fill('练琴')
  if (eff) await dialog(p).locator('[name=eff]').check()
  await submit(p)
  await expect(p.locator('#nl-save-entry')).toBeVisible()
}
export async function record(p: Page, min: number, note = '') {
  await dialog(p)
    .getByRole('button', { name: min + '分钟', exact: true })
    .click()
  if (note) await dialog(p).locator('[name=note]').fill(note)
  await submit(p)
  await expect(dialog(p)).toHaveCount(0)
}
export async function file(p: Page) {
  await nav(p, 'settings')
  const [download] = await Promise.all([p.waitForEvent('download'), act(p, 'download').click()])
  return await readFile(await download.path(), 'utf8')
}
export async function choose(p: Page, text: string) {
  await p
    .locator('#nl-upload')
    .setInputFiles({ name: 'fiction.json', mimeType: 'application/json', buffer: Buffer.from(text) })
}
export async function restoreJSON(p: Page, text: string) {
  await nav(p, 'settings')
  await choose(p, text)
  await expect(dialog(p)).toContainText('导入预览')
  await submit(p)
  await expect(dialog(p)).toHaveCount(0)
}
export async function demo(p: Page) {
  await p.getByText('先看看示例手记').click()
  await expect(p.locator('.nl-demo')).toBeVisible()
}
export const sum = (p: Page) => p.locator('.nl-table-row.foot .nl-sum')
