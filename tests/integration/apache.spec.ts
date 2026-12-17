import { execFileSync, spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { act, boot, createPiano, expect, nav, record, sum, test } from '../e2e/fixtures'
import { listenLocal } from '../support/serve.mjs'

// An isolated Apache 2.4 process, a throwaway Basic login and real mod_dav_fs.
// Never point this test at an existing collection or system configuration.
test('Apache WebDAV 上创建中文目录，双端恢复、修改、条件写入和再次同步', async ({
  page: a,
  browser,
}) => {
  const root = process.env.HTTPD_ROOT
  if (!root) throw new Error('Set HTTPD_ROOT to an Apache 2.4 installation with bin/ and modules/')
  const httpd = join(root, 'bin', 'httpd')
  const modules = [
    'mpm_event',
    'unixd',
    'authn_core',
    'authn_file',
    'authz_core',
    'authz_user',
    'auth_basic',
    'headers',
    'dav',
    'dav_fs',
  ]
  const password = randomBytes(16).toString('hex')
  const folder = '年轮 + 我的记录'
  const reservation = createServer()
  const endpoint = await listenLocal(reservation)
  await new Promise<void>((resolve) => reservation.close(() => resolve()))
  const dir = await mkdtemp(join(tmpdir(), 'nianlun-dav-'))
  const data = join(dir, 'files')
  const config = join(dir, 'httpd.conf')
  const b = await browser.newPage({ timezoneId: 'Asia/Shanghai' })
  try {
    await mkdir(data)
    execFileSync(join(root, 'bin', 'htpasswd'), ['-ciB', join(dir, 'auth'), 'test'], {
      input: password + '\n',
      stdio: 'pipe',
    })
    await writeFile(
      config,
      `ServerRoot "${dir}"
DefaultRuntimeDir "${dir}"
ServerName 127.0.0.1
Listen ${new URL(endpoint).host}
PidFile "${dir}/server.pid"
ErrorLog "${dir}/error.log"
${modules.map((name) => 'LoadModule ' + name + '_module "' + join(root, 'modules', 'mod_' + name + '.so') + '"').join('\n')}
DocumentRoot "${data}"
DavLockDB "${dir}/locks"
<Directory "${data}">
  Dav On
  AuthType Basic
  AuthName "test"
  AuthBasicProvider file
  AuthUserFile "${dir}/auth"
  <LimitExcept OPTIONS>
    Require valid-user
  </LimitExcept>
  <Limit OPTIONS>
    Require all granted
  </Limit>
  Header always set Access-Control-Allow-Origin "${new URL(process.env.NIANLUN_TEST_URL!).origin}"
  Header always set Access-Control-Allow-Methods "GET, PUT, PROPFIND, MKCOL"
  Header always set Access-Control-Allow-Headers "Authorization, Content-Type, Depth, If-Match, If-None-Match"
  Header always set Access-Control-Expose-Headers "ETag"
</Directory>\n`,
    )
    execFileSync(httpd, ['-t', '-f', config], { stdio: 'pipe' })
    const server = spawn(httpd, ['-X', '-f', config], { stdio: 'inherit' })
    const waitFor = async (p: Page, stage: string) => {
      const panel = p.locator('#nl-sync')
      await expect
        .poll(async () => {
          const current = await panel.getAttribute('data-stage')
          return current === 'error' ? await panel.locator('.nl-sync-msg').innerText() : current
        })
        .toBe(stage)
    }
    try {
      await expect
        .poll(() =>
          fetch(endpoint, { method: 'OPTIONS' })
            .then((r) => r.status)
            .catch(() => 0),
        )
        .toBe(200)
      for (const page of [a, b]) {
        await boot(page)
        if (page === a) {
          await createPiano(a)
          await record(a, 20, '初次同步')
        }
        await nav(page, 'settings')
        await act(page, 'sync:manual').click()
        await act(page, 'sync:webdav').click()
        await page.locator('#webdav-endpoint').fill(endpoint)
        await page.locator('#webdav-folder').fill(folder)
        await page.locator('#webdav-username').fill('test')
        await page.locator('#webdav-password').fill(password)
        await act(page, 'webdav:connect').click()
        await waitFor(page, 'confirm')
        if (page === a) expect(await readdir(data)).toEqual([])
        await act(page, 'sync:confirm').click()
        await waitFor(page, 'done')
        await act(page, 'sync:test').click()
        await expect(page.locator('#nl-sync')).toContainText('未测试写入')
        await nav(page, 'home')
        await expect(sum(page)).toHaveText('20')
      }
      await b.locator('.nl-cell.chosen').click()
      await record(b, 30, '另一台设备')
      for (const page of [b, a]) {
        await nav(page, 'settings')
        await act(page, 'sync:now').click()
        await waitFor(page, 'done')
        await nav(page, 'home')
        await expect(sum(page)).toHaveText('50')
      }
      const files = await readdir(join(data, folder))
      expect(files.filter((file) => /^nianlun-v2-[0-9a-f]{32}\.json$/.test(file))).toHaveLength(2)
    } finally {
      if (server.exitCode === null && server.signalCode === null) {
        const ended = once(server, 'exit')
        server.kill()
        await ended
      }
    }
  } finally {
    await b.close()
    await rm(dir, { recursive: true, force: true })
  }
})
