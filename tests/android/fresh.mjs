// Start the offline recording test from a blank journal without clearing an
// install, touching the main transfer sample or using private SQLite APIs.
import { strict as assert } from 'node:assert'
import { expect } from '@playwright/test'
process.env.NIANLUN_TEST_AVD = '1'
const { appId, webView, act, cold } = await import('./device.mjs')
assert.equal(appId, 'app.nianlun.trial.uitest')
cold()
await webView(async (p) => {
  await act(p, 'page:settings').click()
  await p.locator('#nl-upload').evaluate((input) => {
    const text = JSON.stringify({
      application: 'nianlun',
      format: 2,
      created: new Date().toISOString(),
      rows: [],
    })
    const data = new DataTransfer()
    data.items.add(new File([text], 'blank.json', { type: 'application/json' }))
    input.files = data.files
    input.dispatchEvent(new Event('change', { bubbles: true }))
  })
  const sheet = p.locator('dialog[open]')
  await expect(sheet).toContainText('导入预览')
  await expect(sheet).toContainText('0 笔')
  await sheet.locator('[type=submit]').click()
  await expect(sheet).toHaveCount(0)
  await act(p, 'page:home').click()
  await expect(p.locator('.nl-entry')).toHaveCount(0)
  await expect(p.locator('.nl-cell')).toHaveCount(0)
})
await import('./record.mjs')
