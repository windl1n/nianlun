import { test, expect, nav, createPiano, record, sum } from './fixtures'
import { staticSite } from './serve.mjs'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { cp, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'

for (const base of ['/nianlun/', '/journal-test.v1/']) {
  test(
    '静态子路径 ' + base + ' 资源、清单、安装、升级与离线路由保留手记',
    async ({ page: p, context }, info) => {
      const root = info.outputPath('site')
      if (base === '/nianlun/') await cp('dist', root, { recursive: true })
      else
        await promisify(execFile)(
          process.execPath,
          ['node_modules/vite/bin/vite.js', 'build', '--outDir', root],
          { env: { ...process.env, NIANLUN_BASE: base } },
        )
      const server = staticSite(root, base)
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
      const url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + base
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
        await p.goto(url)
        await expect(p.locator('.nl-week')).toBeVisible()
        await p.waitForFunction(() => !!navigator.serviceWorker.controller)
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
          id: './',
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
        await writeFile(worker, old.replace(/^const VERSION="[^"]+"/, 'const VERSION="release-two"'))
        await p.getByRole('button', { name: '检查更新' }).click()
        await p.getByRole('button', { name: '立即更新' }).click()
        await expect(p.locator('meta[name=site-update]')).toHaveAttribute('content', 'ok')
        await expect(p.getByText('离线资源已就绪')).toBeVisible()
        expect(await p.evaluate(() => caches.keys())).toEqual(
          expect.arrayContaining(['nianlun:/different/:test', 'nianlun:' + base + ':release-two']),
        )
        expect(await p.evaluate(() => caches.keys())).not.toContain(report.names[0])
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
