import { expect } from '@playwright/test'
import { setTimeout as delay } from 'node:timers/promises'
import { webView, act, cold, shot, shell } from './device.mjs'
import assert from 'node:assert/strict'

assert.equal(
  shell('pm', 'list', 'packages', 'com.google.android.gms'),
  '',
  'Use a dedicated AOSP image without Play services',
)
cold()
await webView(async (p) => {
  await act(p, 'page:settings').click()
  if (await p.locator('#nl-sync[data-provider="s3"]').count()) await act(p, 'sync:drive').click()
  await act(p, 'drive:authorize').click()
  await expect(p.locator('.nl-drive')).toContainText('需要可用的 Google Play 服务')
  await p.locator('.nl-drive').evaluate((el) => el.scrollIntoView({ block: 'center' }))
  await delay(600)
  shot('drive-unavailable')
  await act(p, 'page:home').click()
  await expect(p.locator('.nl-table-row.foot .nl-sum')).toHaveText('40')
  await p.locator('.nl-cell.chosen').click()
  await expect(p.locator('#nl-save-entry')).toBeEnabled()
  await act(p, 'close').click()
  console.log('Unavailable Google Play services: actionable notice and local recording available')
})
