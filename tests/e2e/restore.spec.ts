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
  sum,
} from './fixtures'

test('预览备份时另一个窗口追加，过期预览不能覆盖新记录', async ({ page: p, context }) => {
  await boot(p)
  await createPiano(p)
  await record(p, 20, '预览之前')
  const before = await file(p)
  await choose(p, before)
  await expect(dialog(p)).toContainText('1 笔')
  const q = await context.newPage()
  await boot(q)
  await q.locator('.nl-cell.chosen').click()
  await record(q, 10, '预览后新增')
  await expect(sum(q)).toHaveText('30')
  await submit(p)
  await expect(dialog(p).getByRole('alert')).toContainText('预览后手记已有变化')
  await expect(dialog(p).getByRole('button', { name: '替换并导入' })).toBeDisabled()
  await dialog(p).getByRole('button', { name: '放弃草稿并刷新' }).click()
  await nav(p, 'home')
  await expect(sum(p)).toHaveText('30')
  await expect(p.locator('.nl-stream')).toContainText('预览后新增')
  await p.reload()
  await expect(p.locator('.nl-entry')).toHaveCount(2)
  await q.close()
})

test('另一窗口恢复手记后，原草稿留在表单并且不能混入新手记', async ({ page: p, context }) => {
  await boot(p)
  await createPiano(p)
  await record(p, 20, '原来的一笔')
  const before = await file(p)
  await nav(p, 'home')
  await p.locator('.nl-cell.chosen').click()
  await record(p, 30, '应该在副本里')
  await p.locator('.nl-entry').first().click()
  await dialog(p).locator('[name=note]').fill('保留的草稿')
  const q = await context.newPage()
  await boot(q)
  await expect(sum(q)).toHaveText('50')
  await restoreJSON(q, before)
  await submit(p)
  await expect(dialog(p).getByRole('alert')).toContainText('手记已经变化')
  await expect(dialog(p).locator('[name=note]')).toHaveValue('保留的草稿')
  await expect(dialog(p).getByText('将草稿另存为新记录')).toHaveCount(0)
  await expect(p.locator('#nl-save-entry')).toBeDisabled()
  await dialog(p).getByRole('button', { name: '放弃草稿并刷新' }).click()
  await expect(sum(p)).toHaveText('20')
  expect(JSON.parse(await file(p)).rows).toEqual(JSON.parse(before).rows)
  await act(q, 'recovery').click()
  await expect(dialog(q)).toContainText('2 笔')
  await submit(q)
  await nav(q, 'home')
  await expect(sum(q)).toHaveText('50')
  await expect(q.locator('.nl-stream')).toContainText('应该在副本里')
  await expect(q.locator('.nl-stream')).not.toContainText('保留的草稿')
  await q.close()
})

test('真实浏览器内导入在最后一步失败，重开后原手记和上次副本完整', async ({ page: p }) => {
  await boot(p)
  await createPiano(p)
  await record(p, 20, '可恢复的第一笔')
  const first = await file(p)
  await nav(p, 'home')
  await p.locator('.nl-cell.chosen').click()
  await record(p, 30, '可恢复的第二笔')
  const previous = await file(p)
  await restoreJSON(p, first)
  await choose(p, previous)
  await expect(dialog(p)).toContainText('2 笔')
  await p.evaluate(() => {
    // Trigger failure after replacing both the current rows and the recovery
    // rows in the transaction, but before their shared revision is saved.
    const put = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name === 'meta') {
        IDBObjectStore.prototype.put = put
        throw new DOMException('测试空间不足', 'QuotaExceededError')
      }
      return put.apply(this, args)
    }
  })
  await submit(p)
  await expect(dialog(p).getByRole('alert')).toContainText('当前手记未替换')
  await p.reload()
  expect(JSON.parse(await file(p)).rows).toEqual(JSON.parse(first).rows)
  await act(p, 'recovery').click()
  await expect(dialog(p)).toContainText('2 笔')
  await submit(p)
  await expect(dialog(p)).toHaveCount(0)
  expect(JSON.parse(await file(p)).rows).toEqual(JSON.parse(previous).rows)
  await nav(p, 'home')
  await expect(sum(p)).toHaveText('50')
})
