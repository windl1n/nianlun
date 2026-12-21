import {
  test,
  expect,
  act,
  nav,
  dialog,
  submit,
  boot,
  createPiano,
  record,
  file,
  choose,
  restoreJSON,
  saveSample,
  sum,
  demo,
} from './fixtures'

test('练琴两笔、断网关闭重开、文件恢复、修改、撤销及副本回退', async ({ page: p, context, browser }) => {
  await boot(p)
  await p.evaluate(async () => {
    await navigator.serviceWorker.ready
  })
  await context.setOffline(true)
  await createPiano(p, true)
  await dialog(p).getByRole('button', { name: '0.8 倍有效度' }).click()
  await record(p, 20, '音阶')
  await p.locator('.nl-cell.chosen').click()
  await expect(dialog(p).locator('#nl-save-entry')).toHaveText('记录 20 分钟')
  await expect(dialog(p).locator('[data-wheel=eff] .sel')).toHaveText('1.0')
  await record(p, 20, '和弦')
  await p.close()
  const q = await context.newPage()
  await boot(q)
  await expect(sum(q)).toHaveText('40')
  await expect(q.locator('.nl-entry')).toHaveCount(2)
  await expect(q.locator('.nl-entry').first()).toContainText('和弦')
  const text = await file(q)
  expect(JSON.parse(text).rows.filter((v: { key: string }) => v.key.startsWith('entry/'))).toHaveLength(
    2,
  )
  const dest = await browser.newPage({ timezoneId: 'Asia/Shanghai', locale: 'zh-CN' })
  await boot(dest)
  await restoreJSON(dest, text)
  await nav(dest, 'home')
  await expect(sum(dest)).toHaveText('40')
  await dest.locator('.nl-entry').first().click()
  await record(dest, 10)
  await expect(sum(dest)).toHaveText('30')
  await act(dest, 'undo').click()
  await expect(sum(dest)).toHaveText('40')
  await dest.locator('.nl-entry').first().click()
  await dialog(dest).getByLabel('删除这笔记录').click()
  await submit(dest)
  await expect(sum(dest)).toHaveText('20')
  await restoreJSON(dest, text)
  await act(dest, 'recovery').click()
  await expect(dialog(dest)).toContainText('1 笔')
  await submit(dest)
  await nav(dest, 'home')
  await expect(sum(dest)).toHaveText('20')
  await dest.close()
  await saveSample('piano-40', text)
})
test('跨周默认日期跟随本地时钟，手动补记不变', async ({ page: p }) => {
  await boot(p, '2026-12-13T23:59:00+08:00')
  await createPiano(p)
  await record(p, 20)
  await nav(p, 'activities')
  await p.clock.fastForward(180000)
  await p.getByLabel('记录练琴').click()
  const date = dialog(p).locator('[name=date]')
  await expect(date).toHaveValue('2026-12-14')
  await record(p, 20, '周一')
  await nav(p, 'home')
  await expect(sum(p)).toHaveText('20')
  await expect(p.locator('.nl-date.chosen b')).toHaveText('14')
  await p.locator('.nl-cell.chosen').click()
  await date.fill('2026-12-10')
  await expect(dialog(p).locator('.nl-date-pick')).toContainText('12月10日')
  await p.clock.fastForward(86400000)
  await expect(date).toHaveValue('2026-12-10')
  await record(p, 20, '补记')
  await expect(sum(p)).toHaveText('40')
})
test('首次读取迟迟没有返回时可重新打开，保留原手记', async ({ page: p }) => {
  await boot(p)
  await createPiano(p)
  await record(p, 20, '读取前')
  await p.addInitScript(() => {
    if (sessionStorage.getItem('read-stalled')) return
    sessionStorage.setItem('read-stalled', 'yes')
    const get = IDBObjectStore.prototype.get
    IDBObjectStore.prototype.get = function (...args) {
      if (this.name === 'meta') return new Promise(() => {}) as unknown as IDBRequest
      return get.apply(this, args)
    }
  })
  await p.reload()
  await expect(p.getByRole('status')).toContainText('正在打开')
  await p.clock.fastForward(12500)
  await expect(p.getByRole('status')).toContainText('请勿清除数据')
  await p.getByRole('button', { name: '重新打开' }).click()
  await expect(sum(p)).toHaveText('20')
  await expect(p.locator('.nl-entry')).toContainText('读取前')
})
test('真实 IndexedDB 注入写入故障，保留草稿且重试恰好保存一次', async ({ page: p }) => {
  await boot(p)
  await createPiano(p)
  await dialog(p).locator('[name=note]').fill('待重试')
  await p.evaluate(() => {
    const old = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name === 'rows') {
        IDBObjectStore.prototype.put = old
        throw new DOMException('模拟空间不足', 'QuotaExceededError')
      }
      return old.apply(this, args)
    }
  })
  await submit(p)
  await expect(dialog(p).locator('[role=alert]')).toContainText('重试')
  await expect(dialog(p).locator('[name=note]')).toHaveValue('待重试')
  await expect(p.locator('.nl-note')).not.toContainText('已记录')
  await expect(sum(p)).toHaveText('0')
  await dialog(p).getByRole('button', { name: '重试' }).click()
  await expect(p.locator('.nl-note')).toContainText('已记录')
  await p.reload()
  await expect(p.locator('.nl-entry')).toHaveCount(1)
  await expect(p.locator('.nl-entry')).toContainText('待重试')
})
test('两个标签页不同新增不丢失，同一笔修改冲突可保留两份', async ({ page: p, context }) => {
  await boot(p)
  await createPiano(p)
  const q = await context.newPage()
  await boot(q)
  await act(q, 'quick').click()
  await dialog(q).getByText('练琴').click()
  await Promise.all([record(p, 20, 'A'), record(q, 20, 'B')])
  await expect(sum(p)).toHaveText('40')
  await expect(sum(q)).toHaveText('40')
  await Promise.all([p, q].map((page) => page.locator('.nl-entry').filter({ hasText: 'A' }).click()))
  await record(p, 30, '窗口A')
  await dialog(q).locator('[name=note]').fill('窗口B')
  await submit(q)
  await expect(dialog(q).getByRole('alert')).toContainText('另一处')
  await expect(dialog(q).locator('[name=note]')).toHaveValue('窗口B')
  await dialog(q).getByText('将草稿另存为新记录').click()
  await expect(sum(p)).toHaveText('70')
  await q.reload()
  await expect(q.locator('.nl-entry')).toHaveCount(3)
  await expect(q.locator('.nl-stream')).toContainText('窗口A')
  await expect(q.locator('.nl-stream')).toContainText('窗口B')
})
test('备份校验值保护可解析的数字，错误时不开放替换，原文件仍可恢复', async ({ page: p }) => {
  await boot(p)
  await createPiano(p)
  await record(p, 20, '校验前')
  const backup = await file(p)
  expect(JSON.parse(backup).sha256).toMatch(/^[0-9a-f]{64}$/)
  const altered = backup.replace('"min":20', '"min":21')
  expect(altered).not.toEqual(backup)
  await choose(p, altered)
  await expect(p.getByRole('alert')).toContainText('校验值不符')
  await expect(dialog(p)).toHaveCount(0)
  await nav(p, 'home')
  await expect(sum(p)).toHaveText('20')
  await nav(p, 'settings')
  await choose(p, backup)
  await expect(dialog(p)).toContainText('SHA-256 一致')
  await submit(p)
  await expect(dialog(p)).toHaveCount(0)
  await nav(p, 'home')
  await expect(sum(p)).toHaveText('20')
})
test('损坏文件不替换，示例与个人数据完全分离', async ({ page: p }) => {
  await boot(p)
  await createPiano(p)
  await record(p, 20, '自己的笔记')
  const backup = await file(p)
  await choose(p, '{bad')
  await expect(p.getByRole('alert')).toContainText('未改动')
  await act(p, 'demo').click()
  await expect(p.locator('.nl-demo')).toBeVisible()
  await expect(p.locator('.nl-stream')).not.toContainText('自己的笔记')
  await nav(p, 'settings')
  await expect(p.locator('#nl-upload')).toHaveCount(0)
  await expect(p.locator('[data-act=download]')).toHaveCount(0)
  await act(p, 'demo').click()
  await expect(sum(p)).toHaveText('20')
  expect(JSON.parse(await file(p)).rows).toEqual(JSON.parse(backup).rows)
})
test('示例数据可离线打开，主要入口无脚本错误', async ({ page: p, context }) => {
  await boot(p)
  await p.evaluate(async () => {
    await navigator.serviceWorker.ready
  })
  await context.setOffline(true)
  await p.reload()
  await demo(p)
  await expect(sum(p)).toHaveText('710')
  await nav(p, 'ring')
  await expect(p.locator('.nl-fraction')).toHaveAttribute('data-total', '19450')
  for (const mode of ['month', 'stack', 'years', 'year']) {
    await act(p, 'mode:' + mode).click()
    await expect(p.locator('path[data-date]').first()).toBeAttached()
  }
})
