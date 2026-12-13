import { expect, chromium } from '@playwright/test'
import { existsSync, readFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { staticSite } from '../e2e/serve.mjs'
import { legacy } from '../legacy.mjs'
import { webView, act, cold, shot, out, waitNode, tapNode, adb, shell, tree } from './device.mjs'
import assert from 'node:assert/strict'

const sum = (p) => p.locator('.nl-table-row.foot .nl-sum')
const confirm = async (p) => {
  await expect(p.locator('dialog[open]')).toContainText('导入预览')
  await p.locator('dialog[open] [type=submit]').click()
  await expect(p.locator('dialog[open]')).toHaveCount(0)
}
const byKey = (a, b) => a.key.localeCompare(b.key)
const read = (path) => JSON.parse(readFileSync(path, 'utf8')).rows.sort(byKey)
async function exportAndroid(p, path) {
  const names = () =>
    shell('ls', '-1', '/sdcard/Download')
      .split(/\r?\n/)
      .filter((x) => /^年轮备份-[\d-]+\.json$/.test(x))
  const before = new Set(names())
  await act(p, 'page:settings').click()
  await act(p, 'download').click()
  const save = await waitNode(/resource-id="android:id\/button1"/)
  const filename = tree().match(
    /<node [^>]*text="(年轮备份-[\d-]+\.json)"[^>]*class="android.widget.EditText"/,
  )?.[1]
  assert.ok(filename, 'AOSP DocumentsUI should suggest a JSON name')
  shot('save-document')
  tapNode(save)
  await expect(act(p, 'download')).toBeEnabled({ timeout: 12000 })
  await delay(700)
  assert.deepEqual(
    names().filter((n) => !before.has(n)),
    [filename],
  )
  adb('pull', '/sdcard/Download/' + filename, path)
  return read(path)
}
async function importAndroid(p, path) {
  const filename = 'QA-' + Date.now() + '.json'
  const target = '/sdcard/Download/' + filename
  adb('push', path, target)
  shell(
    'am',
    'broadcast',
    '-a',
    'android.intent.action.MEDIA_SCANNER_SCAN_FILE',
    '-d',
    'file://' + target,
  )
  await delay(1400)
  await act(p, 'page:settings').click()
  await act(p, 'upload').click()
  const node = await waitNode(new RegExp('text="' + filename.replace('.json', '(\\.json)?') + '"'))
  shot('pick-document')
  tapNode(node)
  await expect(p.locator('dialog[open]')).toContainText('导入预览', { timeout: 12000 })
  await delay(600)
  shot('preview')
  await confirm(p)
}
const fromAndroid = out + 'piano-40.json'
const fromWeb = out + 'browser.json'
const backToWeb = out + 'returned.json'
const chrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const server = staticSite()
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const browser = await chromium.launch({
  executablePath: process.env.CHROME_BIN || (existsSync(chrome) ? chrome : undefined),
})
try {
  cold()
  await webView(async (p) => {
    const total = await sum(p).innerText()
    if (total === '50' || (total === '0' && (await p.getByLabel('展开或收起音乐').count()))) {
      if (total === '50') await expect(p.locator('.nl-stream')).toContainText('网页追加')
      await act(p, 'page:settings').click()
      await act(p, 'recovery').click()
      await confirm(p)
      await act(p, 'page:home').click()
    }
    await expect(sum(p)).toHaveText('40')
    await expect(p.locator('.nl-entry')).toHaveCount(2)
    await expect(p.locator('.nl-stream')).toContainText('音阶 1')
    const rows = await exportAndroid(p, fromAndroid)
    assert.equal(rows.filter((r) => r.value?.kind === 'entry').length, 2)
    console.log('Android SQLite → DocumentsUI → exported JSON')
  })
  const p = await browser.newPage({ locale: 'zh-CN', timezoneId: 'UTC' })
  const date = read(fromAndroid).find((r) => r.value?.kind === 'entry').value.date
  await p.clock.install({ time: new Date(date + 'T12:00:00Z') })
  await p.goto('http://127.0.0.1:' + server.address().port + '/nianlun/')
  await expect(sum(p)).toHaveText('0')
  await act(p, 'page:settings').click()
  await p.locator('#nl-upload').setInputFiles(fromAndroid)
  await confirm(p)
  await act(p, 'page:home').click()
  await expect(sum(p)).toHaveText('40')
  await expect(p.locator('.nl-entry')).toHaveCount(2)
  await expect(p.locator('.nl-stream')).toContainText('音阶 2')
  console.log('Fresh Chrome IndexedDB restored both 20 minute entries and notes')
  await p.locator('.nl-cell.chosen').click()
  await p.getByRole('button', { name: '10分钟', exact: true }).click()
  await p.getByRole('button', { name: '0.8 倍有效度', exact: true }).click()
  await p.locator('[name=note]').fill('网页追加')
  await p.locator('#nl-save-entry').click()
  await expect(sum(p)).toHaveText('50')
  await act(p, 'page:settings').click()
  await p.locator('#base-unit').selectOption('5')
  await act(p, 'pref-mode:month').click()
  const [download] = await Promise.all([p.waitForEvent('download'), act(p, 'download').click()])
  await download.saveAs(fromWeb)
  await webView(async (p) => {
    await importAndroid(p, fromWeb)
    await expect(p.locator('#base-unit')).toHaveValue('5')
    await expect(act(p, 'pref-mode:month')).toHaveAttribute('aria-pressed', 'true')
    await act(p, 'page:home').click()
    await expect(sum(p)).toHaveText('50')
    await expect(p.locator('.nl-stream')).toContainText('网页追加')
    const after = await exportAndroid(p, backToWeb)
    assert.deepEqual(after, read(fromWeb))
    console.log('Chrome → system file picker → SQLite → JSON: every entity and clock matched')
    await act(p, 'recovery').click()
    await confirm(p)
    await act(p, 'page:home').click()
    await expect(sum(p)).toHaveText('40')
    console.log('Pre-import recovery restored 40 minutes')
  })
  const rich = out + 'browser-rich.json'
  await p
    .locator('#nl-upload')
    .setInputFiles({
      name: 'legacy.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(legacy())),
    })
  await confirm(p)
  const [full] = await Promise.all([p.waitForEvent('download'), act(p, 'download').click()])
  await full.saveAs(rich)
  const expected = read(rich)
  assert.ok(expected.some((r) => r.value?.kind === 'correction'))
  assert.ok(expected.some((r) => r.value?.rounds?.length === 2))
  assert.ok(expected.some((r) => r.value?.monthly))
  assert.ok(expected.some((r) => r.value?.kind === 'combo'))
  await webView(async (p) => {
    await importAndroid(p, rich)
    try {
      await expect(act(p, 'pref-mode:month')).toHaveAttribute('aria-pressed', 'true')
      await act(p, 'page:ring').click()
      await expect(p.locator('.nl-fraction')).toBeVisible()
      await act(p, 'page:activities').click()
      await act(p, 'tab:all').click()
      await act(p, 'detail:p').click()
      await expect(p.locator('dialog .nl-detail-prog')).toContainText('5 / 12 课')
      await expect(p.locator('dialog summary').last()).toContainText('8 / 12 课')
      await act(p, 'close').click()
      const rows = await exportAndroid(p, out + 'returned-rich.json')
      assert.deepEqual(rows, expected)
      console.log(
        'Legacy rounds, positions, corrections, effectiveness, month, combo and preferences matched',
      )
    } finally {
      if (await p.locator('dialog[open]').count()) await act(p, 'close').click()
      await act(p, 'page:settings').click()
      await act(p, 'recovery').click()
      await confirm(p)
      await act(p, 'page:home').click()
      await expect(sum(p)).toHaveText('40')
    }
  })
} finally {
  await browser.close()
  server.closeAllConnections()
  server.close()
}
