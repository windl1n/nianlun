import 'fake-indexeddb/auto'
import { describe, it, expect } from 'vitest'
import { IndexedDriver } from '../../src/storage/indexed'
import { Conflict, Repository, put, remove, detachCategories } from '../../src/storage/repository'
import { uid, type Rows, type Key, type Activity } from '../../src/domain/model'
import { Journal, pinnedFirst } from '../../src/domain/journal'
import { decodeFile, exportFile } from '../../src/domain/backup'
import { delta, dominates, planMerge, resolveMerge } from '../../src/sync/merge'
import {
  link,
  saveInactive,
  unlink,
  synchronize,
  saveReview,
  type Cloud,
  type Replica,
  SyncError,
} from '../../src/sync/service'
import { entry, fixture } from '../support/journal'
import { describePlan } from '../../src/ui/sync/conflicts'

class Storage implements Cloud {
  constructor(readonly provider: Cloud['provider'] = 'webdav') {}
  owner = 'owner-A'
  files = new Map<string, Replica>()
  reads = 0
  writes = 0
  interrupted: 'before' | 'lost' | null = null
  onRead = async () => {}
  onWrite = async () => {}
  async read() {
    this.reads++
    const result = structuredClone(Array.from(this.files.values()))
    await this.onRead()
    return result
  }
  async write(actor: string, fileId: string | undefined, rows: Rows) {
    await this.onWrite()
    if (this.interrupted === 'before') throw new SyncError('network')
    this.writes++
    if (fileId) expect(this.files.get(fileId)?.actor).toBe(actor)
    const id = fileId ?? uid()
    this.files.set(id, { actor, fileId: id, rows: decodeFile(exportFile(rows)).rows })
    if (this.interrupted === 'lost') throw new SyncError('network')
  }
}
async function device(cloud: Storage, rows: Rows = new Map()) {
  const repo = new Repository(await IndexedDriver.open(uid()))
  const start = await repo.replace(await repo.driver.read(), rows)
  await link(repo, start, cloud.owner, cloud.provider)
  const read = () => repo.driver.read()
  const edit = async (...args: Parameters<typeof put>[0][]) => repo.edit(await read(), args.map(put))
  const sync = (signal = new AbortController().signal) => synchronize(repo, cloud, signal)
  const ok = async () => {
    const result = await sync()
    if (result.type !== 'done') throw Error('Unexpected conflict')
    return result
  }
  return { repo, read, edit, sync, ok, db: async () => new Journal((await read()).rows) }
}
const initial = () => fixture([entry('original')])
async function pair() {
  const cloud = new Storage()
  const a = await device(cloud, initial()),
    b = await device(cloud)
  await a.ok()
  await b.ok()
  return { a, b, cloud }
}
describe('分设备双向同步', () => {
  it('置顶顺序同步到另一台设备，原活动顺序不变', async () => {
    const { a, b } = await pair()
    const db = await a.db()
    await a.edit({ ...db.activity('t'), pinOrder: 1 }, { ...db.activity('p'), pinOrder: 2 })
    await a.ok()
    await b.ok()
    const remote = (await b.db()).activities
    expect(remote.map((a) => a.id)).toEqual(['p', 't'])
    expect(
      remote
        .slice()
        .sort(pinnedFirst)
        .map((a) => a.id),
    ).toEqual(['t', 'p'])
  })
  it('旧版同步省略置顶顺序时不产生假冲突，旧版后续改名仍保留已知顺序', async () => {
    const { a, b } = await pair()
    const piano = (await a.db()).activity('p')
    await a.edit({ ...piano, pinOrder: 2 })
    await a.ok()
    await b.ok()
    const ranked = (await a.read()).rows
    const legacy = (await b.read()).rows
    const key = 'activity/p'
    legacy.set(key, { ...legacy.get(key)!, value: piano })
    for (const [local, remote] of [
      [ranked, legacy],
      [legacy, ranked],
    ]) {
      const plan = planMerge(local, [remote])
      expect(plan.conflicts).toEqual([])
      expect(plan.rows.get(key)).toEqual(ranked.get(key))
    }
    await b.edit({ ...piano, name: '钢琴' })
    await b.ok()
    await a.ok()
    expect((await a.db()).activity('p')).toMatchObject({ name: '钢琴', pinOrder: 2 })
    await a.edit({ ...piano, pin: false })
    await a.ok()
    await b.ok()
    expect((await b.db()).activity('p').pinOrder).toBeUndefined()
  })
  it('旧版重新置顶时不继承已取消或有分歧的排序', () => {
    const key = 'activity/p'
    const piano = new Journal(initial()).activity('p')
    const state = (clock: Record<string, number>, patch: Partial<Activity> = {}): Rows =>
      new Map([[key, { key, clock, changedAt: 1, value: { ...piano, ...patch } }]])
    const legacy = state({ a: 3, b: 1 })
    const ranked = state({ a: 1 }, { pinOrder: 1 })
    const unpinned = state({ a: 2 }, { pin: false })
    const other = state({ b: 1 }, { pinOrder: 2 })
    for (const cloud of [
      [ranked, unpinned],
      [other, ranked],
    ]) {
      expect(planMerge(legacy, cloud).rows.get(key)).toEqual(legacy.get(key))
    }
  })
  it('并发调整同一活动的置顶顺序仍需确认', async () => {
    const { a, b } = await pair()
    const piano = (await a.db()).activity('p')
    await a.edit({ ...piano, pinOrder: 1 })
    await b.edit({ ...piano, pinOrder: 2 })
    await a.ok()
    expect((await b.sync()).type).toBe('review')
  })
  it('其他标签已替换凭据时，旧会话在读取云端前停止', async () => {
    const cloud = new Storage()
    const { repo, read } = await device(cloud, initial())
    const old = { iv: 'old', ciphertext: 'old-data' }
    await link(repo, await read(), cloud.owner, cloud.provider, old)
    await link(repo, await read(), cloud.owner, cloud.provider, { iv: 'new', ciphertext: 'new-data' })
    await expect(
      synchronize(repo, cloud, new AbortController().signal, false, old),
    ).rejects.toMatchObject({ code: 'unlinked' })
    expect(cloud.reads).toBe(0)
  })
  it('另一标签写入同步时间不阻止删除凭据，已替换的凭据不能凭旧确认删除', async () => {
    const cloud = new Storage('s3')
    const { repo, read, edit, ok } = await device(cloud, initial())
    const saved = { iv: 'old', ciphertext: 'old-data' }
    const before = await link(repo, await read(), cloud.owner, cloud.provider, saved)
    await edit(entry('concurrent'))
    await ok()
    const synced = await read()
    const removed = await unlink(repo, before, 's3')
    expect(removed.head.savedS3).toBeUndefined()
    expect(removed.head.linked).toBe(false)
    expect(removed.head.lastSync).toBe(synced.head.lastSync)
    expect(removed.rows).toEqual(synced.rows)

    const stale = await link(repo, removed, cloud.owner, cloud.provider, saved)
    const replacement = { iv: 'new', ciphertext: 'new-data' }
    await link(repo, stale, cloud.owner, cloud.provider, replacement)
    await expect(unlink(repo, stale, 's3')).rejects.toBeInstanceOf(Conflict)
    expect((await read()).head.savedS3).toEqual(replacement)
  })
  it('另一标签切到手动后，过期的自动任务在读取云端前停止，手动仍可同步', async () => {
    const cloud = new Storage()
    const { repo, read, ok } = await device(cloud, initial())
    await repo.reconcile(await read(), [], { manualSync: true })
    await expect(synchronize(repo, cloud, new AbortController().signal, true)).rejects.toMatchObject({
      code: 'cancelled',
    })
    expect(cloud.reads).toBe(0)
    await ok()
    expect(cloud.writes).toBe(1)
    expect(exportFile((await read()).rows)).not.toContain('manualSync')
    expect((await repo.replace(await read(), initial())).head.manualSync).toBe(true)
  })
  it('两台空白设备各自建立未分类，创建时刻不同也自动收敛，真实改名仍提示', async () => {
    const cloud = new Storage()
    const a = await device(cloud),
      b = await device(cloud)
    const cat = {
      kind: 'category',
      id: 'uncategorized',
      name: '未分类',
      color: 'pine',
      icon: 'sprout',
    } as const
    await a.edit({ ...cat, order: 100 })
    await b.edit({ ...cat, order: 90 })
    await a.ok()
    await b.ok()
    await a.ok()
    expect((await a.db()).categories).toEqual([{ ...cat, order: 90 }])
    expect(delta((await a.read()).rows, (await b.read()).rows)).toHaveLength(0)
    await a.edit({ ...cat, name: '日常', order: 90 })
    await b.edit({ ...cat, name: '杂记', order: 90 })
    await a.ok()
    expect((await b.sync()).type).toBe('review')
  })
  it('相同筛选按选择集合合并，名称消歧保留可容纳的中文及完整字符', async () => {
    const cloud = new Storage()
    const a = await device(cloud, initial()),
      b = await device(cloud, initial())
    const name = '琴'.repeat(76) + '🎻🎹'
    const combo = {
      kind: 'combo',
      id: 'rec',
      name: '日常',
      cats: ['music', 'anime'],
      ids: ['p', 't'],
    } as const
    for (const [d, id] of [
      [a, 'c1'],
      [b, 'c2'],
    ] as const) {
      await d.edit(
        { kind: 'category', id, name, icon: 'music', color: 'pine' },
        {
          ...combo,
          cats: d === a ? [...combo.cats] : [...combo.cats].reverse(),
          ids: d === a ? [...combo.ids] : [...combo.ids].reverse(),
        },
      )
    }
    await a.ok()
    const result = await b.ok()
    expect(result.renamed).toEqual(['琴'.repeat(76) + '（2）'])
    await a.ok()
    expect(delta((await a.read()).rows, (await b.read()).rows)).toHaveLength(0)
  })
  it('独立离线新增、并行首次联网，重试后自动收敛，无重复上传', async () => {
    const { a, b, cloud } = await pair()
    await a.edit(entry('local', { min: 10 }))
    await b.edit(entry('other', { min: 15 }))
    await Promise.all([a.ok(), b.ok()])
    await a.ok()
    await b.ok()
    const writes = cloud.writes
    await a.ok()
    await b.ok()
    expect(cloud.writes).toBe(writes)
    expect(cloud.files.size).toBe(2)
    expect((await a.db()).minutes((await a.db()).entries)).toBe(45)
    expect((await b.db()).entries).toEqual((await a.db()).entries)
    expect((await a.read()).head.syncedRevision).toBe((await a.read()).head.revision)
  })
  it('离线删除不会被旧设备或旧备份复活，篡改系统时间不能逆转版本', async () => {
    const { a, b, cloud } = await pair()
    const old = await a.read()
    await a.repo.edit(old, [remove(entry('original'))])
    await b.ok()
    await a.ok()
    await b.ok()
    const c = await device(cloud, old.rows)
    await c.ok()
    expect((await c.db()).entries).toHaveLength(0)
    expect((await b.read()).rows.get('entry/original')?.value).toBeNull()
    expect(dominates({ long: 2, late: 1 }, { long: 1 })).toBe(true)
    expect(dominates({ long: 200 }, { late: 1 })).toBe(false)
  })
  it('删除分类与离线新增活动、记录、折叠和筛选合并后，不复活分类或丢失活动', async () => {
    const { a, b } = await pair()
    const db = await a.db()
    const edits = detachCategories(db.rows, new Map([['music', ['p']]])).edits
    await a.repo.edit(await a.read(), [remove(db.category('music')), ...edits])
    await b.edit(
      { ...db.activity('p'), id: 'new', name: '吉他', status: 'pause' },
      entry('lesson', { a: 'new', min: 30 }),
      { ...db.prefs, closed: ['music'] },
      { kind: 'combo', id: 'practice', name: '乐器', cats: ['music'], ids: [] },
    )
    await a.ok()
    await b.ok()
    await a.ok()
    const next = await a.db()
    expect(next.cats.has('music')).toBe(false)
    expect(next.byCategory.get('uncategorized')?.map((v) => v.id)).toEqual(['new', 'p'])
    expect(next.activity('new').status).toBe('pause')
    expect(next.prefs.closed).toEqual([])
    expect(next.combos.find((c) => c.id === 'practice')).toMatchObject({ cats: [], ids: ['new', 'p'] })
    expect(next.minutes(next.entries)).toBe(50)
    expect((await b.read()).rows).toEqual(next.rows)
  })
  it('空的未分类被删除后，离线新增的活动转到新分类，保留原删除标记', async () => {
    const { a, b } = await pair()
    const db = await a.db()
    const cat = { ...db.category('music'), id: 'uncategorized', name: '未分类' }
    await a.edit(cat)
    await a.ok()
    await b.ok()
    await a.repo.edit(await a.read(), [remove(cat)])
    await b.edit({ ...db.activity('p'), id: 'late', cat: cat.id }, entry('late', { a: 'late' }))
    await a.ok()
    await b.ok()
    await a.ok()
    const after = await a.db()
    expect(after.rows.get('category/uncategorized')?.value).toBeNull()
    expect(after.category(after.activity('late').cat).name).toBe('未分类')
    expect(after.rowsFor(after.activity('late'))).toHaveLength(1)
    expect((await b.read()).rows).toEqual(after.rows)
  })
  for (const erase of [false, true]) {
    it(
      erase ? '删除与编辑并发，明确选择删除后两端都消失' : '同一笔两端修改，按明确选择覆盖历史并收敛',
      async () => {
        const { a, b, cloud } = await pair()
        await a.edit(entry('original', { note: '端甲' }))
        if (erase) await b.repo.edit(await b.read(), [remove(entry('original'))])
        else await b.edit(entry('original', { note: '端乙' }))
        await a.ok()
        const writes = cloud.writes
        const review = await b.sync()
        if (review.type !== 'review') throw Error('Expected review')
        expect(review.plan.conflicts.map((c) => c.key)).toEqual(['entry/original'])
        expect(review.plan.conflicts[0].options[0].local).toBe(true)
        expect(cloud.writes).toBe(writes)
        await expect(saveReview(b.repo, review, new Map())).rejects.toThrow('未选择')
        await saveReview(b.repo, review, new Map([['entry/original', 0]]))
        await b.ok()
        await a.ok()
        await b.ok()
        expect((await a.db()).entries.map((r) => r.note)).toEqual(erase ? [] : ['端乙'])
        expect((await b.read()).rows).toEqual((await a.read()).rows)
      },
    )
  }
  it('相同内容的并发修改直接合并，三端不同值选择后压过所有已知版本', async () => {
    const { a, b, cloud } = await pair()
    await a.edit(entry('original', { min: 35 }))
    await b.edit(entry('original', { min: 35 }))
    await a.ok()
    await b.ok()
    await a.ok()
    const c = await device(cloud)
    await c.ok()
    await a.edit(entry('original', { min: 40 }))
    await b.edit(entry('original', { min: 50 }))
    await c.edit(entry('original', { min: 55 }))
    await Promise.all([a.ok(), b.ok()])
    const result = await c.sync()
    if (result.type !== 'review') throw Error('Expected review')
    expect(result.plan.conflicts[0].options).toHaveLength(3)
    await saveReview(c.repo, result, new Map([['entry/original', 0]]))
    await c.ok()
    await a.ok()
    await b.ok()
    expect((await a.db()).entries[0].min).toBe(55)
  })
  it('存储位置隔离，断开后不触网，文件替换不解除归属，凭据不进备份', async () => {
    const { a, cloud } = await pair()
    const before = cloud.reads
    cloud.owner = 'owner-B'
    await expect(a.ok()).rejects.toMatchObject({ code: 'wrong-account' })
    await unlink(a.repo, await a.read())
    expect((await a.db()).entries).toHaveLength(1)
    await a.edit(entry('offline'))
    await expect(a.ok()).rejects.toMatchObject({ code: 'unlinked' })
    await a.repo.replace(await a.read(), initial())
    await expect(link(a.repo, await a.read(), cloud.owner, cloud.provider)).rejects.toMatchObject({
      code: 'wrong-account',
    })
    expect(cloud.reads).toBe(before)
    const text = exportFile((await a.read()).rows)
    expect(text).not.toMatch(/owner-A|owner-B|lastSync|linked|syncedRevision|access_token/)
  })
  it('上传途中失败与响应丢失都能重试，不重复创建', async () => {
    const cloud = new Storage(),
      a = await device(cloud, initial())
    cloud.interrupted = 'before'
    await expect(a.ok()).rejects.toMatchObject({ code: 'network' })
    expect(cloud.files.size).toBe(0)
    cloud.interrupted = 'lost'
    await expect(a.ok()).rejects.toMatchObject({ code: 'network' })
    expect((await a.read()).head.lastSync).toBeNull()
    cloud.interrupted = null
    expect((await a.ok()).uploaded).toBe(false)
    expect(cloud.files.size).toBe(1)
    const b = await device(cloud)
    await b.ok()
    expect((await b.db()).entries).toHaveLength(1)
  })
  it('本地在下载、上传和冲突选择期间继续记录，过期结果不能覆盖', async () => {
    const { a, b, cloud } = await pair()
    await a.edit(entry('x'))
    await a.ok()
    cloud.onRead = async () => {
      await b.edit(entry('extra'))
    }
    await expect(b.ok()).rejects.toBeInstanceOf(Conflict)
    cloud.onRead = async () => {}
    cloud.onWrite = async () => {
      await b.edit(entry('more'))
    }
    await expect(b.ok()).rejects.toBeInstanceOf(Conflict)
    cloud.onWrite = async () => {}
    await b.ok()
    await a.ok()
    expect((await a.db()).entries).toHaveLength(4)
    await a.edit(entry('original', { note: '甲' }))
    await a.ok()
    await b.edit(entry('original', { note: '乙' }))
    const review = await b.sync()
    if (review.type !== 'review') throw Error('Expected review')
    await b.edit(entry('another'))
    await expect(saveReview(b.repo, review, new Map([['entry/original', 0]]))).rejects.toBeInstanceOf(
      Conflict,
    )
    expect((await b.db()).entries).toHaveLength(5)
  })
  it('下载过程中取消或断开，不提交合并或上传旧数据', async () => {
    const { a, b, cloud } = await pair()
    await a.edit(entry('x'))
    await a.ok()
    const writes = cloud.writes
    const ctl = new AbortController()
    cloud.onRead = async () => ctl.abort()
    await expect(b.sync(ctl.signal)).rejects.toMatchObject({ code: 'cancelled' })
    cloud.onRead = async () => {
      await unlink(b.repo, await b.read())
    }
    await expect(b.ok()).rejects.toBeInstanceOf(Conflict)
    expect((await b.db()).entries).toHaveLength(1)
    expect(cloud.writes).toBe(writes)
  })
  it('两端各自重新开始，选择当前遍次仍能保留所有历史及归属', async () => {
    const { a, b } = await pair()
    for (const [d, id] of [
      [a, 'a'],
      [b, 'b'],
    ] as const) {
      const x: Activity = (await d.db()).activity('p')
      await d.edit(
        { ...x, unit: '页', total: 100, rounds: [...x.rounds, id] },
        entry(id, { round: id, pos: id === 'a' ? 2 : 3 }),
      )
    }
    await a.ok()
    const review = await b.sync()
    if (review.type !== 'review') throw Error('Expected review')
    const summary = describePlan(review.plan)
    const descriptions = review.plan.conflicts[0].options.map((o) => summary(o.row.value))
    expect(descriptions[0]).toContain('第 2 遍 · 本遍 20分钟 · 进度 3 / 100 页')
    expect(descriptions[1]).toContain('进度 2 / 100 页')
    expect(descriptions[1]).toContain('钢琴图标 · 松绿')
    await saveReview(b.repo, review, new Map<Key, number>([['activity/p', 0]]))
    await b.ok()
    await a.ok()
    const db = await a.db()
    expect(db.activity('p').rounds).toEqual(['first', 'a', 'b'])
    expect(db.progress(db.activity('p'))).toBe(3)
    expect(db.progress(db.activity('p'), 'a')).toBe(2)
  })
  it('独立创建同名分类，自动保留两个标识和引用，交换合并顺序一致', async () => {
    const cloud = new Storage()
    const a = await device(cloud),
      b = await device(cloud)
    for (const [d, id] of [
      [a, 'xx'],
      [b, 'yy'],
    ] as const) {
      await d.edit(
        { kind: 'category', id, name: '手作', color: 'pine', icon: 'sprout' },
        { kind: 'combo', id, name: '喜爱', ids: [], cats: [id] },
      )
    }
    const left = (await a.read()).rows,
      right = (await b.read()).rows
    const m = resolveMerge(planMerge(left, [right]), new Map(), 'actor', 1)
    const n = resolveMerge(planMerge(right, [left]), new Map(), 'actor', 1)
    expect(delta(m.rows, n.rows)).toHaveLength(0)
    expect(m.renamed).toEqual(['手作（2）', '喜爱（2）'])
    await a.ok()
    await b.ok()
    await a.ok()
    const db = await a.db()
    expect(db.categories.map((c) => c.id)).toEqual(['xx', 'yy'])
    expect(db.combos.map((c) => c.cats)).toEqual([['xx'], ['yy']])
  })
})

it('WebDAV 与 S3 可分别保存，切换只启用一项，并保留各自的归属和凭据', async () => {
  const dav = new Storage()
  const { repo, read, ok } = await device(dav, initial())
  const available = { iv: 'webdav', ciphertext: 'sealed-dav' }
  await link(repo, await read(), dav.owner, dav.provider, available)
  const s3 = new Storage('s3')
  s3.owner = 'folder-A'
  await ok()
  const syncS3 = () => synchronize(repo, s3, new AbortController().signal)
  await expect(syncS3()).rejects.toMatchObject({ code: 'wrong-account' })
  expect(s3.reads).toBe(0)
  const sealed = { iv: 'nonce', ciphertext: 'sealed-test-data', owner: s3.owner }
  const before = await read()
  const separate = await saveInactive(repo, before, 's3', sealed)
  expect(separate.head).toMatchObject({
    provider: 'webdav',
    linked: true,
    savedS3: sealed,
    autoS3: false,
    autoWebDAV: true,
    syncedRevision: separate.head.revision,
    lastSync: before.head.lastSync,
  })
  expect(separate.head.s3Owner).toBeUndefined()
  await expect(syncS3()).rejects.toMatchObject({ code: 'wrong-account' })
  expect(s3.reads).toBe(0)
  const linked = await link(repo, separate, s3.owner, s3.provider, sealed)
  expect(linked.head).toMatchObject({
    provider: 's3',
    lastSync: null,
    webdavOwner: dav.owner,
    autoWebDAV: false,
    savedWebDAV: available,
    s3Owner: s3.owner,
    autoS3: true,
    savedS3: sealed,
  })
  await expect(syncS3()).resolves.toMatchObject({ type: 'done', uploaded: true })
  expect(s3.writes).toBe(1)
  const priorReads = dav.reads
  await expect(ok()).rejects.toMatchObject({ code: 'wrong-account' })
  expect(dav.reads).toBe(priorReads)
  const forgot = await unlink(repo, await read(), 'webdav')
  expect(forgot.head).toMatchObject({
    linked: true,
    provider: 's3',
    autoS3: true,
    savedS3: sealed,
    syncedRevision: forgot.head.revision,
  })
  expect(forgot.head.savedWebDAV).toBeUndefined()
  const changed = await repo.edit(forgot, [put(entry('local'))])
  const resaved = await saveInactive(repo, changed.snapshot, 'webdav', {
    ...available,
    owner: dav.owner,
  })
  expect(resaved.head.syncedRevision).toBe(forgot.head.syncedRevision)
  await expect(link(repo, forgot, dav.owner, 'webdav', available)).rejects.toBeInstanceOf(Conflict)
  expect((await read()).head.provider).toBe('s3')
  const replaced = await repo.replace(await read(), initial())
  expect(replaced.head.linked).toBe(false)
  expect(replaced.head.savedS3).toEqual(sealed)
  expect(replaced.head.autoS3).toBe(false)
  await expect(link(repo, replaced, 'other', 's3')).rejects.toMatchObject({ code: 'wrong-account' })
  await expect(link(repo, replaced, 'other', 'webdav')).rejects.toMatchObject({ code: 'wrong-account' })
  await link(repo, replaced, dav.owner, dav.provider)
  await ok()
  expect((await read()).head.savedS3).toEqual(sealed)
  expect(exportFile((await read()).rows)).not.toMatch(
    /folder-A|owner-A|s3Owner|provider|sealed-test-data/,
  )
})
