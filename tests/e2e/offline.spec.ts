import { test, expect, nav, createPiano, record, sum, dialog, act } from './fixtures'
import { listenLocal, staticSite } from './serve.mjs'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { cp, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createHash } from 'node:crypto'

test('顶部查看网页版本和离线状态，支持检查更新、键盘和点按外部关闭', async ({ page: p, context }) => {
  await p.setViewportSize({ width: 320, height: 640 })
  await p.goto(process.env.NIANLUN_TEST_URL!)
  const badge = act(p, 'status')
  const pop = p.locator('.nl-status-pop')
  await expect(badge).toHaveText('仅本机')
  await badge.click()
  await expect(pop).toBeInViewport({ ratio: 0.99 })
  await expect(act(p, 'status:check')).toBeEnabled()
  await act(p, 'status:check').click()
  await expect(badge).toHaveText('已是最新版')
  await expect(pop).toContainText('仅本机')
  await p.keyboard.press('Escape')
  await expect(pop).toBeHidden()
  await expect(badge).toBeFocused()
  await context.setOffline(true)
  await expect(badge).toHaveText('离线中')
  await badge.click()
  await expect(act(p, 'status:check')).toBeDisabled()
  await p.locator('.nl-logo').click()
  await expect(pop).toBeHidden()
  await context.setOffline(false)
})

for (const base of ['/nianlun/', '/journal-test.v1/', '/']) {
  test(
    '静态子路径 ' + base + ' 资源、清单、安装、升级与离线路由保留手记',
    async ({ page: p, context, browserName }, info) => {
      // Each worker owns its output directory. No test writes to shared dist/.
      const root = info.outputPath('site')
      if (base === '/nianlun/') await cp('dist', root, { recursive: true })
      else
        await promisify(execFile)(
          process.execPath,
          ['node_modules/vite/bin/vite.js', 'build', '--bypass-lock', '--outDir', root],
          { env: { ...process.env, NIANLUN_BASE: base } },
        )
      const server = staticSite(root, base)
      const urlBase = await listenLocal(server)
      const url = urlBase + base
      try {
        const requests: string[] = []
        context.on('request', (r) => {
          const address = new URL(r.url())
          // Monitor the app's own paths and optional Google integration only.
          // Browser extensions may issue unrelated requests on the test host.
          if (
            address.origin === new URL(url).origin ||
            /(^|\.)(google|googleapis)\.com$/.test(address.hostname)
          ) {
            requests.push(address.origin + address.pathname)
          }
        })
        const first = await p.goto(url)
        expect(first?.status()).toBe(200)
        expect(first?.headers()['cache-control']).toBe('no-cache')
        expect(first?.headers()['cross-origin-opener-policy']).toBe('same-origin-allow-popups')
        await expect(p.locator('.nl-week')).toBeVisible()
        await p.waitForFunction(() => !!navigator.serviceWorker.controller)
        if (browserName === 'chromium') {
          const cdp = await context.newCDPSession(p)
          const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors')
          expect(installabilityErrors.filter((err) => err.errorId !== 'in-incognito')).toEqual([])
          expect((await cdp.send('Page.getAppId')).appId).toBe(url)
          await cdp.detach()
        }
        const report = await p.evaluate(async () => {
          const reg = await navigator.serviceWorker.ready
          const manifestUrl = document.querySelector<HTMLLinkElement>('link[rel=manifest]')!.href
          const manifest = await (await fetch(manifestUrl)).json()
          const names = await caches.keys()
          const cache = await caches.open(names[0])
          const assets = (await cache.keys()).map((r) => r.url)
          await caches.open('nianlun:/different/:test')
          return {
            scope: reg.scope,
            script: reg.active?.scriptURL,
            manifestUrl,
            manifest,
            assets,
            names,
          }
        })
        expect(report.scope).toBe(url)
        expect(report.script).toBe(url + 'sw.js')
        expect(report.manifestUrl).toBe(url + 'manifest.webmanifest')
        expect(report.manifest).toMatchObject({
          name: '年轮 · 时间手记',
          display: 'standalone',
          id: base,
          scope: './',
          start_url: './',
        })
        expect(report.assets).toEqual(
          expect.arrayContaining(
            [
              'index.html',
              'manifest.webmanifest',
              'icon-192.png',
              'icon-512.png',
              'maskable-512.png',
            ].map((k) => url + k),
          ),
        )
        expect(report.assets.every((x) => x.startsWith(url) && !x.includes('?'))).toBeTruthy()
        await createPiano(p)
        await record(p, 20, '更新前')
        const other = await context.newPage()
        await other.goto(url)
        await other.locator('.nl-cell.chosen').click()
        await dialog(other).locator('[name=note]').fill('另一页的草稿')
        await nav(p, 'settings')
        await expect(p.getByText('离线资源已就绪')).toBeVisible()
        const worker = join(root, 'sw.js'),
          index = join(root, 'index.html')
        const old = await readFile(worker, 'utf8')
        expect(old).toMatch(/^const VERSION="[0-9a-f]+"/)
        await writeFile(
          index,
          (await readFile(index, 'utf8')).replace(
            '<head>',
            '<head><meta name="site-update" content="ok">',
          ),
        )
        const revised = old.replace(/^const VERSION="[^"]+"/, 'const VERSION="release-two"')
        const assets = JSON.parse(old.match(/ASSETS=(\[.*\])/)![1]) as string[]
        const hashes = JSON.parse(old.match(/INTEGRITY=(\[.*\])/)![1]) as string[]
        hashes[assets.indexOf('index.html')] =
          'sha256-' +
          createHash('sha256')
            .update(await readFile(index))
            .digest('base64')
        await writeFile(
          worker,
          revised.replace(/INTEGRITY=\[.*\]/, 'INTEGRITY=' + JSON.stringify(hashes)),
        )
        // The draft tab can start its own update check on navigation. In
        // Firefox the waiting worker may replace the button mid-click.
        const update = p.getByRole('button', { name: '立即更新' })
        if (!(await update.isVisible())) {
          try {
            await p.getByRole('button', { name: '检查更新' }).click({ timeout: 2500 })
          } catch (error) {
            if (!(await update.isVisible())) throw error
          }
        }
        await update.click()
        await expect(p.locator('meta[name=site-update]')).toHaveAttribute('content', 'ok')
        await expect(p.getByText('离线资源已就绪')).toBeVisible()
        expect(await p.evaluate(() => caches.keys())).toEqual(
          expect.arrayContaining(['nianlun:/different/:test', 'nianlun:' + base + ':release-two']),
        )
        expect(await p.evaluate(() => caches.keys())).not.toContain(report.names[0])
        await expect(dialog(other).locator('[name=note]')).toHaveValue('另一页的草稿')
        await expect(other.locator('meta[name=site-update]')).toHaveCount(0)
        await nav(p, 'home')
        await expect(sum(p)).toHaveText('20')
        await expect(p.locator('.nl-entry')).toContainText('更新前')
        await nav(p, 'ring')
        await context.setOffline(true)
        await p.reload()
        await expect(p.locator('#nl-stats-graph')).toBeVisible()
        await p.goto(url + 'index.html?launch=pwa#/home')
        await expect(sum(p)).toHaveText('20')
        await p.locator('.nl-cell.chosen').click()
        await record(p, 20, '离线更新后')
        await expect(sum(p)).toHaveText('40')
        await record(other, 10, '另一页的草稿')
        await expect(sum(p)).toHaveText('50')
        await expect(p.locator('.nl-stream')).toContainText('另一页的草稿')
        await nav(other, 'settings')
        await act(other, 'demo').click()
        await expect(other.locator('.nl-demo')).toBeVisible()
        await other.close()
        await nav(p, 'settings')
        await p
          .getByRole('button', { name: /打开示例|进入示例|查看示例|示例手记/ })
          .first()
          .click()
        await expect(p.locator('.nl-demo')).toBeVisible()
        expect(requests.filter((x) => !x.startsWith(url))).toEqual([])
      } finally {
        server.closeAllConnections()
        server.close()
      }
    },
  )
}

test('单个静态资源被清理时提示修复，重试后可离线重开原手记', async ({ page: p, context }) => {
  await p.goto(process.env.NIANLUN_TEST_URL!)
  await p.waitForFunction(() => !!navigator.serviceWorker.controller)
  await createPiano(p)
  await record(p, 20, '修复前')
  await nav(p, 'settings')
  await expect(p.getByText('离线资源已就绪')).toBeVisible()
  await nav(p, 'home')
  expect(
    await p.evaluate(async () => {
      const cache = await caches.open((await caches.keys())[0])
      return cache.delete(document.querySelector<HTMLScriptElement>('script[type=module]')!.src)
    }),
  ).toBe(true)
  await nav(p, 'settings')
  await expect(p.getByText('离线缓存不可用')).toBeVisible()
  await p.getByRole('button', { name: '重试缓存' }).click()
  await expect(p.getByText('离线资源已就绪')).toBeVisible()
  await context.setOffline(true)
  await p.reload()
  await nav(p, 'home')
  await expect(sum(p)).toHaveText('20')
  await expect(p.locator('.nl-entry')).toContainText('修复前')
})
test('更新混入损坏资源时保留上一个可用离线版本', async ({ page: p, context }, info) => {
  const root = info.outputPath('mixed')
  await cp('dist', root, { recursive: true })
  const server = staticSite(root)
  const urlBase = await listenLocal(server)
  try {
    const url = urlBase + '/nianlun/'
    await p.goto(url)
    await p.waitForFunction(() => !!navigator.serviceWorker.controller)
    await createPiano(p)
    await record(p, 20, '保留')
    await nav(p, 'settings')
    await expect(p.getByText('离线资源已就绪')).toBeVisible()
    const before = await p.evaluate(() => caches.keys())
    const worker = join(root, 'sw.js')
    const old = await readFile(worker, 'utf8')
    await writeFile(join(root, 'index.html'), '<html>wrong build</html>')
    await writeFile(worker, old.replace(/^const VERSION="[^"]+"/, 'const VERSION="bad-assets"'))
    await p.getByRole('button', { name: '检查更新' }).click()
    await expect(p.getByText(/更新下载未完成/)).toBeVisible()
    expect(await p.evaluate(() => caches.keys())).toEqual(before)
    await expect(p.getByRole('button', { name: '立即更新' })).toHaveCount(0)
    await context.setOffline(true)
    await p.reload()
    await nav(p, 'home')
    await expect(sum(p)).toHaveText('20')
    await expect(p.locator('.nl-entry')).toContainText('保留')
  } finally {
    server.closeAllConnections()
    server.close()
  }
})
