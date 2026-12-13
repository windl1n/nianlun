import { afterEach, expect, it, vi } from 'vitest'
import { AndroidDriver, type NativeJournal } from '../../src/storage/android'
import { newHead } from '../../src/storage/repository'

afterEach(() => {
  vi.useRealTimers()
})

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((finish) => {
    resolve = finish
  })
  return { promise, resolve }
}

it('首次打开的回调丢失，仅补读一次并沿用初始标识，迟到的结果不覆盖当前库', async () => {
  vi.useFakeTimers()
  const first = deferred<Awaited<ReturnType<NativeJournal['read']>>>()
  const head = { ...newHead(), revision: 20 }
  const read = vi
    .fn<NativeJournal['read']>()
    .mockReturnValueOnce(first.promise)
    .mockResolvedValue({ head, rows: [] })
  const commit = vi.fn<NativeJournal['commit']>()
  const driver = new AndroidDriver({ read, commit })
  const pending = driver.read()
  await vi.advanceTimersByTimeAsync(3400)
  expect(read).toHaveBeenCalledTimes(1)
  await vi.advanceTimersByTimeAsync(200)
  const response = await pending
  expect(read).toHaveBeenCalledTimes(2)
  expect(read.mock.calls[1][0]).toBe(read.mock.calls[0][0])
  first.resolve({ head: newHead(), rows: [] })
  await vi.advanceTimersByTimeAsync(15000)
  expect(response.head).toEqual(head)
  expect(read).toHaveBeenCalledTimes(2)
  expect(commit).not.toHaveBeenCalled()
})

it('读取明确报错或正常完成时不补读，写入超时不重复提交', async () => {
  vi.useFakeTimers()
  const head = newHead()
  const read = vi
    .fn<NativeJournal['read']>()
    .mockRejectedValueOnce(new Error('存储不可用'))
    .mockResolvedValue({ head, rows: [] })
  const result = deferred<{ ok: boolean }>()
  const commit = vi.fn<NativeJournal['commit']>().mockReturnValue(result.promise)
  await expect(new AndroidDriver({ read, commit }).read()).rejects.toThrow('存储不可用')
  const driver = new AndroidDriver({ read, commit })
  await expect(driver.read()).resolves.toMatchObject({ head })
  const pending = driver.commit({ head, expected: 0, updates: [], replace: false })
  await vi.advanceTimersByTimeAsync(30000)
  expect(read).toHaveBeenCalledTimes(2)
  expect(commit).toHaveBeenCalledTimes(1)
  result.resolve({ ok: true })
  await expect(pending).resolves.toBe(true)
})
