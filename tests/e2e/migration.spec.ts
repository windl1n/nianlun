import { test, expect, act, boot, dialog, file, nav, submit, sum } from './fixtures'
import { newHead } from '../../src/storage/repository'
import { openDocument } from '../../src/domain/backup'
import { entry, fixture } from '../support/journal'

test('旧网页库写入中断后重开可重试，升级不丢原始实体、版本与导入前副本', async ({ page: p }) => {
  const old = fixture([
    entry('old', { note: '升级前' }),
    ...Array.from({ length: 110 }, (_, i) => entry('past' + i, { date: '2024-11-10', ord: i + 1 })),
  ])
  const recovery = fixture([entry('previous', { min: 10, note: '旧版副本' })])
  const seed = process.env.NIANLUN_TEST_URL! + 'seed-v1.html'
  await p.route(seed, (route) =>
    route.fulfill({ contentType: 'text/html', body: '<!DOCTYPE html><title>DB migration</title>' }),
  )
  await p.goto(seed)
  await p.evaluate(
    ({ head, rows, copy }) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('nianlun-journal', 1)
        req.onupgradeneeded = () => {
          const items = req.result.createObjectStore('rows', { keyPath: 'key' })
          const recovery = req.result.createObjectStore('recovery', { keyPath: 'key' })
          req.result.createObjectStore('meta').put(head, 'head')
          for (const v of rows) items.put(v)
          for (const v of copy) recovery.put(v)
        }
        req.onsuccess = () => {
          req.result.close()
          resolve()
        }
        req.onerror = () => reject(req.error)
      }),
    {
      head: { ...newHead(), hasRecovery: true, revision: 44 },
      rows: [...old.values()],
      copy: [...recovery.values()],
    },
  )
  await boot(p)
  await expect(sum(p)).toHaveText('20')
  await act(p, 'add:p:2026-12-13').click()
  await dialog(p).getByRole('button', { name: '20分钟', exact: true }).click()
  await dialog(p).locator('[name=note]').fill('升级后')
  await p.evaluate(() => {
    const before = IDBObjectStore.prototype.put
    let n = 0
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name === 'rows' && ++n === 7) {
        IDBObjectStore.prototype.put = before
        const close = new Event('beforeunload', { cancelable: true })
        window.dispatchEvent(close)
        sessionStorage.setItem('pending-write', String(close.defaultPrevented))
        throw new DOMException('测试存储空间不足', 'QuotaExceededError')
      }
      return before.apply(this, args)
    }
  })
  await submit(p)
  await expect(dialog(p).getByRole('alert')).toContainText('重试')
  await expect(dialog(p).locator('[name=note]')).toHaveValue('升级后')
  expect(await p.evaluate(() => sessionStorage.getItem('pending-write'))).toBe('true')
  expect(
    await p.evaluate(() => window.dispatchEvent(new Event('beforeunload', { cancelable: true }))),
  ).toBe(true)
  await p.reload()
  await expect(sum(p)).toHaveText('20')
  expect((await openDocument(await file(p))).rows).toEqual(old)
  await nav(p, 'home')
  await act(p, 'add:p:2026-12-13').click()
  await dialog(p).getByRole('button', { name: '20分钟', exact: true }).click()
  await dialog(p).locator('[name=note]').fill('升级后')
  await submit(p)
  await expect(sum(p)).toHaveText('40')
  await p.reload()
  await expect(sum(p)).toHaveText('40')
  const later = await openDocument(await file(p))
  for (const [key, item] of old) expect(later.rows.get(key)).toEqual(item)
  expect(later.rows.size).toBe(old.size + 1)
  await act(p, 'recovery').click()
  await submit(p)
  await expect(dialog(p)).toHaveCount(0)
  await nav(p, 'home')
  await expect(sum(p)).toHaveText('10')
  await expect(p.locator('.nl-entry')).toContainText('旧版副本')
  expect((await openDocument(await file(p))).rows).toEqual(recovery)
})
