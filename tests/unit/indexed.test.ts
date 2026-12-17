import 'fake-indexeddb/auto'
import { openDB } from 'idb'
import { expect, it, vi } from 'vitest'
import { IndexedDriver } from '../../src/storage/indexed'
import { newHead, put, remove, Repository } from '../../src/storage/repository'
import { uid, type Version } from '../../src/domain/model'
import { entry, fixture } from '../support/journal'

const sample = (prefix: string) =>
  fixture(Array.from({ length: 570 }, (_, i) => entry(prefix + i, { note: prefix, ord: i + 1 })))

function failWrite(store: 'rows' | 'recovery') {
  const original = IDBObjectStore.prototype.put
  let written = 0
  return vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (
    this: IDBObjectStore,
    value,
  ) {
    if (this.name === store && ++written === 7)
      throw new DOMException('测试空间不足', 'QuotaExceededError')
    return original.call(this, value)
  })
}

it('v1 已有关联与导入副本，首次写到一半失败后重开，原数据仍可升级', async () => {
  const name = uid()
  const before = sample('v1-')
  const recovery = fixture([entry('pre-import')])
  const head = {
    ...newHead(),
    revision: 91,
    hasRecovery: true,
    s3Owner: 'a'.repeat(64),
    provider: 's3',
    linked: true,
    syncedRevision: 88,
  }
  const v1 = await openDB(name, 1, {
    upgrade(db) {
      const rows = db.createObjectStore('rows', { keyPath: 'key' })
      const copy = db.createObjectStore('recovery', { keyPath: 'key' })
      db.createObjectStore('meta').put(head, 'head')
      for (const row of before.values()) rows.put(row)
      for (const row of recovery.values()) copy.put(row)
    },
    blocking() {
      v1.close()
    },
  })
  const old = await IndexedDriver.open(name)
  const first = await old.read()
  expect(first).toEqual({ head, rows: before })
  expect(await old.recovery()).toEqual(recovery)
  const add = put(entry('more'))
  const spy = failWrite('rows')
  try {
    await expect(new Repository(old).edit(first, [add])).rejects.toThrow('空间不足')
  } finally {
    spy.mockRestore()
    old.close()
  }
  const current = await IndexedDriver.open(name)
  expect(await current.read()).toEqual(first)
  expect(await current.recovery()).toEqual(recovery)
  const edited = await new Repository(current).edit(first, [add])
  current.close()
  await expect(openDB(name, 1)).rejects.toMatchObject({ name: 'VersionError' })
  const reloaded = await IndexedDriver.open(name)
  expect(await reloaded.read()).toEqual(edited.snapshot)
  expect(edited.snapshot.head).toEqual({ ...head, revision: 92 })
  for (const [key, row] of before) expect(edited.snapshot.rows.get(key)).toEqual(row)
  expect(await reloaded.recovery()).toEqual(recovery)
  reloaded.close()
})

it('写入第七组失败时保留手记和旧副本，重试后仅替换一次', async () => {
  const name = uid()
  const driver = await IndexedDriver.open(name)
  const repo = new Repository(driver)
  const earlier = await repo.replace(await driver.read(), sample('early'))
  const current = await repo.replace(earlier, sample('current'))
  const replacement = sample('later')
  for (const part of ['recovery', 'rows'] as const) {
    const spy = failWrite(part)
    try {
      await expect(repo.replace(current, replacement)).rejects.toThrow('空间不足')
    } finally {
      spy.mockRestore()
    }
    expect(await driver.read()).toEqual(current)
    expect(await driver.recovery()).toEqual(earlier.rows)
  }
  const saved = await repo.replace(current, replacement)
  expect(saved.head.revision).toBe(current.head.revision + 1)
  expect((await driver.read()).rows).toEqual(replacement)
  expect(await driver.recovery()).toEqual(current.rows)
  driver.close()
})

it('同组不同记录在两窗口独立修改与删除，逻辑版本各自保留，缺组时拒绝半库', async () => {
  const name = uid()
  const d1 = await IndexedDriver.open(name)
  const first = new Repository(d1)
  const initial = await first.replace(await d1.read(), sample('journal'))
  const inspect = await openDB(name)
  const all: { key: string; items: Version[] }[] = await inspect.getAll('rows')
  expect(all.length).toBeLessThanOrEqual(64)
  const bucket = all.find(
    ({ items }) => items.length >= 3 && items.every((v) => v.value?.kind === 'entry'),
  )!
  const [a, b, c] = bucket.items
  if (a.value?.kind !== 'entry' || b.value?.kind !== 'entry') throw Error('Missing entries')
  const d2 = await IndexedDriver.open(name)
  await Promise.all([
    first.edit(initial, [put({ ...a.value, note: '保留修改' })]),
    new Repository(d2).edit(initial, [remove(b.value)]),
  ])
  const final = await d2.read()
  expect(final.rows.size).toBe(initial.rows.size)
  expect(final.rows.get(a.key)?.value).toMatchObject({ note: '保留修改' })
  expect(final.rows.get(b.key)?.value).toBeNull()
  expect(final.rows.get(c.key)).toEqual(c)
  expect(final).toEqual(await d1.read())
  await inspect.delete('rows', bucket.key)
  await expect(d1.read()).rejects.toThrow('条数')
  d1.close()
  d2.close()
  inspect.close()
})
