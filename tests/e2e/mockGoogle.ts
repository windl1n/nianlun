import type { Page } from '@playwright/test'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { expect } from '@playwright/test'
const driveScope = 'https://www.googleapis.com/auth/drive.appdata'

interface StoredFile {
  id: string
  name: string
  version: string
  data: string
}
export class GoogleMock {
  files = new Map<string, StoredFile>()
  calls: string[] = []
  account = 'testAccount1'
  ttl = 3600
  status = 200
  failAfterWrite = false
  badData = false
  consent = true
  writes = 0
  errors: string[] = []
  readonly token = 'in-memory-test-grant'
  // AOSP has no Google Play services. Intercept the identity result and all
  // Drive network traffic inside this test WebView. SQLite is left intact.
  async emulator(p: Page) {
    await p.exposeFunction(
      'localDriveRequest',
      async (url: string, method: string, headers: Record<string, string>, body: string) => {
        const answer = this.answer(url, method, headers, body)
        if (!answer) throw new Error('connection reset')
        return answer
      },
    )
    await p.evaluate((token) => {
      const local = window as unknown as {
        Capacitor: {
          nativePromise: (name: string, method: string, options?: unknown) => Promise<unknown>
        }
        localDriveRequest: (
          url: string,
          method: string,
          headers: Record<string, string>,
          body: string,
        ) => Promise<{ status: number; body: string }>
      }
      const cap = local.Capacitor
      const original = cap.nativePromise.bind(cap)
      cap.nativePromise = (plugin, method, options) =>
        plugin === 'NianlunDriveAuth'
          ? Promise.resolve(method === 'authorize' ? { token } : undefined)
          : original(plugin, method, options)
      const realFetch = window.fetch.bind(window)
      window.fetch = async (input, init) => {
        const req = new Request(input, init)
        const url = new URL(req.url)
        if (url.origin === location.origin) return realFetch(req)
        if (url.origin !== 'https://www.googleapis.com' || !navigator.onLine)
          throw new Error('no network')
        const result = await local.localDriveRequest(
          req.url,
          req.method,
          Object.fromEntries(req.headers),
          await req.text(),
        )
        return new Response(result.body, { status: result.status })
      }
    }, this.token)
  }
  // Service Workers may bypass browser protocol routing. Keep the SDK,
  // preflight requests and Drive traffic on a second loopback origin. The
  // test app's CSP blocks external scripts and connections independently.
  async intercept(p: Page) {
    const server = createServer(async (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('Access-Control-Allow-Origin', '*')
      res.setHeader('Access-Control-Allow-Headers', 'authorization,content-type,cache-control,pragma')
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,OPTIONS')
      if (req.method === 'OPTIONS') {
        res.writeHead(204).end()
        return
      }
      if (req.url === '/gsi/client') {
        this.calls.push('sdk')
        res.writeHead(200, { 'Content-Type': 'text/javascript' })
          .end(`window.google={accounts:{oauth2:{initTokenClient(c){
      if(c.scope!=='${driveScope}'||c.include_granted_scopes!==false||!c.client_id.startsWith('7777-'))throw Error('Unexpected OAuth config')
      return {requestAccessToken(q){
        if(q.prompt!=='select_account')throw Error('Expected account choice')
        if(!${this.consent}){c.error_callback({type:'popup_closed'});return}
        c.callback({access_token:'${this.token}',scope:c.scope,expires_in:${this.ttl}})
      }}
    }}}}`)
        return
      }
      try {
        const chunks = []
        for await (const chunk of req) chunks.push(chunk)
        const response = this.answer(
          'https://www.googleapis.com' + req.url,
          req.method!,
          req.headers as Record<string, string>,
          Buffer.concat(chunks).toString('utf8'),
        )
        if (response)
          res.writeHead(response.status, { 'Content-Type': 'application/json' }).end(response.body)
        else {
          // Simulate loss after the server has committed the write. Deliver
          // response headers first to prevent a browser transport retry from
          // turning a single test POST into two requests.
          res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Length': '24' })
          res.write('{"id":', () => res.destroy())
        }
      } catch (error) {
        this.errors.push(String(error))
        res.destroy()
      }
    })
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', resolve)
    })
    server.unref()
    const host = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
    p.once('close', () => {
      server.close()
      server.closeAllConnections()
    })
    await p.addInitScript((host) => {
      const el = HTMLScriptElement.prototype
      const src = Object.getOwnPropertyDescriptor(el, 'src')!
      Object.defineProperty(el, 'src', {
        ...src,
        set(value: string) {
          if (value === 'https://accounts.google.com/gsi/client') value = host + '/gsi/client'
          return src.set!.call(this, value)
        },
      })
      const send = window.fetch.bind(window)
      window.fetch = (input, init) => {
        const url = new URL(input instanceof Request ? input.url : input, location.href)
        if (url.origin === location.origin) return send(input, init)
        if (url.origin !== 'https://www.googleapis.com' || typeof input !== 'string')
          throw new Error('Unexpected external fetch')
        return send(host + url.pathname + url.search, init)
      }
    }, host)
    p.on('request', (r) => {
      if (/^https:\/\/(accounts\.google|www\.googleapis)\.com\//.test(r.url()))
        this.errors.push('Unexpected external request')
    })
  }
  private answer(href: string, method: string, headers: Record<string, string>, payload: string) {
    const url = new URL(href)
    const respond = (json: unknown, status = 200) => ({ status, body: JSON.stringify(json) })
    this.calls.push(method + ' ' + url.pathname)
    expect(headers['authorization']).toBe('Bearer ' + this.token)
    expect(href).not.toContain(this.token)
    if (this.status !== 200) return respond({}, this.status)
    if (url.pathname === '/drive/v3/about')
      return respond({ user: { permissionId: this.account, emailAddress: 'tester@example.test' } })
    if (url.pathname === '/drive/v3/files') {
      expect(url.searchParams.get('spaces')).toBe('appDataFolder')
      return respond({
        files: [...this.files.values()].map(({ id, name, version }) => ({ id, name, version })),
      })
    }
    const id = url.pathname.split('/').at(-1)!
    if (method === 'GET' && url.pathname.startsWith('/drive/v3/files/')) {
      const file = this.files.get(id)
      if (!file) return respond({}, 404)
      return { status: 200, body: this.badData ? '{' : file.data }
    }
    if (method === 'POST' && url.pathname === '/upload/drive/v3/files') {
      const split = headers['content-type'].split('boundary=')[1]
      const chunks = payload.split('--' + split)
      const meta = JSON.parse(chunks[1].split('\r\n\r\n')[1])
      expect(meta.parents).toEqual(['appDataFolder'])
      const data = chunks[2].split('\r\n\r\n')[1].trim()
      const newId = 'file-' + (this.files.size + 1)
      this.files.set(newId, { id: newId, name: meta.name, version: '1', data })
      this.writes++
      if (this.failAfterWrite) {
        this.failAfterWrite = false
        return null
      }
      return respond({ id: newId })
    }
    if (method === 'PATCH' && url.pathname.startsWith('/upload/drive/v3/files/')) {
      const file = this.files.get(id)!
      const data = payload
      expect(file.name).toBe('nianlun-v2-' + JSON.parse(data).drive.writer + '.json')
      file.data = data
      file.version = String(Number(file.version) + 1)
      this.writes++
      if (this.failAfterWrite) {
        this.failAfterWrite = false
        return null
      }
      return respond({ id })
    }
    throw new Error('Unexpected Google request')
  }
}
