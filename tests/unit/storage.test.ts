import 'fake-indexeddb/auto'
import { it, expect, describe, vi } from 'vitest'
import { IndexedDriver } from '../../src/storage/indexed'
import { Repository, put, remove, Conflict } from '../../src/storage/repository'
import { Journal } from '../../src/domain/journal'
import { uid } from '../../src/domain/model'
import {
  decodeFile,
  exportFile,
  protectFile,
  openDocument,
  IntegrityError,
} from '../../src/domain/backup'
import { fixture, entry, legacy } from '../support/journal'

async function newJournal() {
  const name = uid()
  const driver = await IndexedDriver.open(name)
  const repo = new Repository(driver)
  const snapshot = await repo.replace(await driver.read(), fixture())
  return { name, repo, driver, snapshot }
}
describe('事务与并发', () => {
  it('新版文件校验内容，未附校验值的旧文件和原型文件仍可读', async () => {
    const rows = fixture([entry('sample', { note: '练琴 · 🎹' })])
    const text = exportFile(rows)
    const checked = await protectFile(text)
    expect((await openDocument(checked)).rows).toEqual(rows)
    expect((await openDocument('\uFEFF' + JSON.stringify(JSON.parse(checked), null, 2))).checked).toBe(
      true,
    )
    expect((await openDocument(text)).checked).toBe(false)
    expect((await openDocument(JSON.stringify(legacy()))).checked).toBe(false)
    await expect(openDocument(checked.replace('🎹', '🎧'))).rejects.toBeInstanceOf(IntegrityError)
    await expect(
      openDocument(checked.replace(/"sha256":"[^"]+"/, '"sha256":null')),
    ).rejects.toBeInstanceOf(IntegrityError)
  })
  it('两次新增、关闭重开、改一笔并撤销，备份还原到空白库', async () => {
    const { driver, repo, snapshot, name } = await newJournal()
    const a = entry('a', { eff: 0.8 }),
      b = entry('b', { ord: 2 })
    const first = await repo.edit(snapshot, [put(a)])
    await repo.edit(first.snapshot, [put(b)])
    driver.close()
    const reopened = new Repository(await IndexedDriver.open(name))
    const loaded = await reopened.driver.read()
    const db = new Journal(loaded.rows)
    expect(db.entries.map((r) => r.id)).toEqual(['b', 'a'])
    expect(db.minutes(db.entries)).toBe(40)
    expect(db.minutes(db.entries, true)).toBe(36)
    const changed = await reopened.edit(loaded, [put({ ...b, min: 10 })])
    const after = new Journal(changed.snapshot.rows)
    expect(after.minutes(after.entries)).toBe(30)
    expect(after.minutes(after.entries, true)).toBe(26)
    const restored = await reopened.edit(changed.snapshot, changed.undo)
    const dest = new Repository(await IndexedDriver.open(uid()))
    const file = decodeFile(exportFile(restored.snapshot.rows))
    await dest.replace(await dest.driver.read(), file.rows)
    expect((await dest.driver.read()).rows).toEqual(restored.snapshot.rows)
  })
  it('两窗口追加都保留，同笔并发或陈旧撤销明确冲突', async () => {
    const { repo, snapshot, name } = await newJournal()
    const second = new Repository(await IndexedDriver.open(name))
    await Promise.all([repo.edit(snapshot, [put(entry('a'))]), second.edit(snapshot, [put(entry('b'))])])
    const base = await repo.driver.read()
    expect(new Journal(base.rows).entries).toHaveLength(2)
    const saved = await repo.edit(base, [put(entry('a', { note: '修改' }))])
    await expect(second.edit(base, [remove(entry('a'))])).rejects.toBeInstanceOf(Conflict)
    const erased = await second.edit(saved.snapshot, [remove(entry('a'))])
    expect(erased.snapshot.rows.get('entry/a')?.value).toBeNull()
    await expect(repo.edit(saved.snapshot, saved.undo)).rejects.toBeInstanceOf(Conflict)
  })
  it('写入或恢复中途失败不会留下一半内容，重试只有一笔', async () => {
    const { repo, snapshot, driver } = await newJournal()
    const fail = () => {
      throw new DOMException('full', 'QuotaExceededError')
    }
    const original = IDBObjectStore.prototype.put
    const spy = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(fail)
    await expect(repo.edit(snapshot, [put(entry('only'))])).rejects.toThrow()
    expect(await driver.read()).toEqual(snapshot)
    const saved = await repo.edit(snapshot, [put(entry('only'))])
    expect(new Journal(saved.snapshot.rows).entries).toHaveLength(1)
    spy.mockImplementation(function (this: IDBObjectStore, v: unknown) {
      if (this.name === 'rows') return fail()
      return original.call(this, v)
    })
    await expect(repo.replace(saved.snapshot, fixture())).rejects.toThrow()
    spy.mockRestore()
    expect(await driver.read()).toEqual(saved.snapshot)
    expect((await driver.recovery())?.size).toBe(0)
  })
  it('原子恢复保留上次副本，旧表单不能跨库写入', async () => {
    const { repo, snapshot, driver } = await newJournal()
    const old = await repo.edit(snapshot, [put(entry('a'))])
    const imported = await repo.replace(old.snapshot, fixture([entry('b')]))
    expect(await driver.recovery()).toEqual(old.snapshot.rows)
    await expect(repo.edit(old.snapshot, [put(entry('c'))])).rejects.toBeInstanceOf(Conflict)
    await repo.replace(imported, (await driver.recovery())!)
    expect((await driver.read()).rows).toEqual(old.snapshot.rows)
  })
})
describe('备份', () => {
  it('原型迁移，保留轮次、历史、修正、组合、偏好，未知设置逐项回退', () => {
    const result = decodeFile(JSON.stringify(legacy()))
    const db = new Journal(result.rows)
    const a = db.activity('p')
    expect(result.total).toBe(60)
    expect(db.progress(a)).toBe(5)
    expect(db.progress(a, a.rounds[0])).toBe(8)
    expect(a.status).toBe('done')
    expect(db.minutes(db.entries, true)).toBe(56)
    expect(db.entries.at(-1)?.note).toBe('左手练习')
    expect(db.prefs.stats).toMatchObject({ mode: 'month', weighted: true, skyZoom: true })
    expect(db.prefs.closed).toEqual([a.cat])
    expect(db.selected(db.combos[0])).toEqual([a])
    expect(decodeFile(exportFile(result.rows)).rows).toEqual(result.rows)
  })
  it('损坏或不一致的文件拒绝导入', () => {
    for (const mutate of [
      (d: ReturnType<typeof legacy>['data']) => d.entries.push(d.entries[0]),
      (d: ReturnType<typeof legacy>['data']) => (d.entries[0].date = '2023-02-29'),
      (d: ReturnType<typeof legacy>['data']) => (d.entries[0].min = -5),
      (d: ReturnType<typeof legacy>['data']) => (d.entries[0].round = 3),
      (d: ReturnType<typeof legacy>['data']) => (d.combos[0].ids = ['missing']),
      (d: ReturnType<typeof legacy>['data']) => (d.acts[0].icon = 'bad" onclick="bad'),
      (d: ReturnType<typeof legacy>['data']) => (d.entries[0].id = 'constructor'),
      (d: ReturnType<typeof legacy>['data']) => (d.entries[0].a = 'missing'),
    ]) {
      const file = legacy()
      mutate(file.data)
      expect(() => decodeFile(JSON.stringify(file))).toThrow()
    }
    for (const bad of ['{', '{}', exportFile(fixture()).replace('"format":2', '"format":999')]) {
      expect(() => decodeFile(bad)).toThrow()
    }
  })
})
