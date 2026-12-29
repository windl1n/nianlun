import { test as base, expect, type Page } from '@playwright/test'
import { readFile, writeFile } from 'node:fs/promises'
export { expect }
const avd = process.env.NIANLUN_TEST_AVD === '1'
const runner = avd
  ? base.extend({
      page: async ({}, use, info) => {
        const { appId, webView, cold, shot, out } = await import('../android/device.mjs')
        expect(appId).toBe('app.nianlun.trial.uitest')
        cold()
        await webView(async (p: Page) => {
          await use(p)
          // Playwright's default screenshot fixture does not own this WebView.
          // Capture only the disposable UI app, before disconnecting DevTools.
          if (info.status === info.expectedStatus) return
          const name = 'ui-failure-' + Date.now()
          shot(name)
          await info.attach('Android screen', { path: out + name + '.png', contentType: 'image/png' })
          const state = await p
            .evaluate(() => ({
              page: document.querySelector('.nl-app')?.getAttribute('data-page'),
              dialog: document.querySelector('dialog[open] .nl-modal-title')?.textContent,
              alert: document.querySelector('[role=alert]')?.textContent,
              save: document.querySelector('dialog[open] [type=submit]')?.textContent,
              focus: document.activeElement?.tagName,
              size: [innerWidth, innerHeight],
              time: new Date().toString(),
            }))
            .catch(() => null)
          if (state)
            await info.attach('WebView state', {
              body: JSON.stringify(state),
              contentType: 'application/json',
            })
        })
      },
    })
  : base
export const test = runner.extend<{ errors: string[] }>({
  errors: [
    async ({ page }, use, info) => {
      const errors: string[] = []
      page.on('pageerror', (error) => errors.push(error.message))
      page.on('console', (m) => {
        if (m.type() !== 'error') return
        const text = m.text()
        // Firefox can report an unrelated browser extension's own blocked
        // requests when the test deliberately takes its context offline.
        if (
          text.includes('Cross-Origin Request Blocked') &&
          /https?:\/\/[\w.-]+\.kaspersky-labs\.com\//.test(text)
        )
          return
        // During this single fault injection the test server closes the socket
        // after accepting a write. The UI must still report it and converge.
        if (info.tags.includes('@drop-response') && /http:\/\/127\.0\.0\.1:\d+\/dav\//.test(text)) return
        if (!text.includes('Failed to load resource')) errors.push(text)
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
  const time = avd
    ? await p.evaluate((local) => new Date(local).getTime(), day.slice(0, 19))
    : new Date(day)
  await p.clock.install({ time })
  if (avd) {
    // A new WebView process still shares the UI-test package's device preferences.
    await p.evaluate(() => localStorage.removeItem('nianlun:/:activity-folds'))
    // Android starts a fresh process per test. Navigation checks the updated
    // local date, so no extra DevTools reload is needed to set the clock.
    // Reset only the extra UI-test package, through the production import code.
    await restoreJSON(
      p,
      JSON.stringify({ application: 'nianlun', format: 2, created: new Date().toISOString(), rows: [] }),
    )
    await nav(p, 'home')
  } else await p.goto(process.env.NIANLUN_TEST_URL!)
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
  if (avd) {
    // Data exchange here stays in memory. transfer.mjs covers the system picker.
    await p.evaluate(() => {
      const cap = (
        window as unknown as {
          Capacitor: {
            nativePromise: (plugin: string, method: string, data: { text: string }) => Promise<unknown>
          }
        }
      ).Capacitor
      const invoke = cap.nativePromise
      cap.nativePromise = (plugin, method, data) => {
        if (plugin === 'NianlunJournal' && method === 'saveDocument') {
          cap.nativePromise = invoke
          document.dispatchEvent(new CustomEvent('qa-export', { detail: data.text }))
          return Promise.resolve({ saved: true })
        }
        return invoke.call(cap, plugin, method, data)
      }
    })
    const [json] = await Promise.all([
      p.evaluate(
        () =>
          new Promise<string>((resolve) =>
            document.addEventListener('qa-export', (e) => resolve((e as CustomEvent).detail), {
              once: true,
            }),
          ),
      ),
      act(p, 'download').click(),
    ])
    return json
  }
  const [download] = await Promise.all([p.waitForEvent('download'), act(p, 'download').click()])
  return await readFile(await download.path(), 'utf8')
}
export async function choose(p: Page, text: string) {
  if (avd) {
    await p.locator('#nl-upload').evaluate((input: HTMLInputElement, text) => {
      const data = new DataTransfer()
      data.items.add(new File([text], 'fiction.json', { type: 'application/json' }))
      input.files = data.files
      input.dispatchEvent(new Event('change', { bubbles: true }))
    }, text)
    return
  }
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

// Only the explicit local sample command collects these fictional downloads.
export async function saveSample(
  name: 'piano-40' | 'week-170' | 'prototype-v1' | 'migrated-v2',
  text: string,
) {
  if (!avd && process.env.NIANLUN_SAMPLES === '1')
    await writeFile(test.info().outputPath('sample-' + name + '.json'), text)
}

export async function deviceContents(p: Page) {
  return p.evaluate(async () => {
    const names = await caches.keys()
    const paths = (
      await Promise.all(names.map(async (n) => (await (await caches.open(n)).keys()).map((r) => r.url)))
    ).flat()
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open('nianlun-journal')
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
    const contents = await Promise.all(
      Array.from(
        db.objectStoreNames,
        (n) =>
          new Promise((resolve) => {
            const req = db.transaction(n).objectStore(n).getAll()
            req.onsuccess = () => resolve(req.result)
          }),
      ),
    )
    db.close()
    return JSON.stringify([paths, contents, localStorage, sessionStorage])
  })
}
