// DevTools reload is a separate stress test, not an Android process restart.
import { strict as assert } from 'node:assert'
import { performance } from 'node:perf_hooks'
process.env.NIANLUN_TEST_AVD = '1'
const { appId, cold, webView, shot } = await import('./device.mjs')
assert.equal(appId, 'app.nianlun.trial.uitest')
cold()
await webView(async (p) => {
  const times = []
  const sum = p.locator('.nl-table-row.foot .nl-sum')
  const initial = await sum.innerText()
  for (let i = 0; i < 20; i++) {
    const begin = performance.now()
    await p.reload()
    try {
      await p.locator('.nl-week').waitFor({ timeout: 15000 })
    } catch (error) {
      shot('reload-delay')
      console.log('reload', i + 1, await p.locator('.nl-start').textContent({ timeout: 2000 }))
      throw error
    }
    assert.equal(await sum.innerText(), initial)
    times.push(Math.round(performance.now() - begin))
  }
  console.log('WebView reloads without data loss', times.length, 'maximum ms', Math.max(...times))

  // Drop just the first response in this page. Both calls still hit the
  // native SQLite plugin, so this also exercises its idempotent initialization.
  await p.addInitScript(() => {
    document.addEventListener('readystatechange', () => {
      if (document.readyState !== 'interactive') return
      const bridge = window.Capacitor
      const send = bridge.nativePromise.bind(bridge)
      const probe = (window.readProbe = { reads: [], commits: 0, replies: 0 })
      bridge.nativePromise = (plugin, method, options) => {
        const result = send(plugin, method, options)
        if (plugin === 'NianlunJournal') {
          if (method === 'commit') probe.commits++
          if (method === 'read') {
            probe.reads.push(options)
            if (probe.reads.length === 1) {
              return result.then(() => {
                probe.replies++
                return new Promise(() => {})
              })
            }
          }
        }
        return result
      }
    })
  })
  const begin = performance.now()
  await p.reload()
  await p.locator('.nl-week').waitFor({ timeout: 15000 })
  assert.equal(await sum.innerText(), initial)
  const probe = await p.evaluate(() => window.readProbe)
  assert.equal(probe.replies, 1)
  assert.equal(probe.commits, 0)
  assert.equal(probe.reads.length, 2)
  assert.deepEqual(probe.reads[0], probe.reads[1])
  const elapsed = Math.round(performance.now() - begin)
  assert.ok(elapsed >= 3400)
  console.log('Dropped first callback. One automatic read, no writes, recovered in ms', elapsed)
})
