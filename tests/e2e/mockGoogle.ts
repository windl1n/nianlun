import type { Page, Route } from '@playwright/test'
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
        let answer: { status: number; body: string } | null = null
        await this.answer({
          request: () => ({
            url: () => url,
            method: () => method,
            headers: () => headers,
            postData: () => body,
          }),
          fulfill: async (data: { body?: string; json?: unknown; status?: number }) => {
            answer = { status: data.status ?? 200, body: data.body ?? JSON.stringify(data.json) }
          },
          abort: async () => {
            throw new Error('connection reset')
          },
        } as unknown as Route)
        if (!answer) throw new Error('Missing mock response')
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
  async intercept(p: Page) {
    await p.context().route('https://accounts.google.com/**', async (route) => {
      this.calls.push('sdk')
      if (route.request().url() !== 'https://accounts.google.com/gsi/client') {
        await route.abort()
        return
      }
      await route.fulfill({
        status: 200,
        contentType: 'text/javascript',
        body: `window.google={accounts:{oauth2:{initTokenClient(c){
      if(c.scope!=='${driveScope}'||c.include_granted_scopes!==false||!c.client_id.startsWith('7777-'))throw Error('Unexpected OAuth config')
      return {requestAccessToken(q){
        if(q.prompt!=='select_account')throw Error('Expected account choice')
        if(!${this.consent}){c.error_callback({type:'popup_closed'});return}
        c.callback({access_token:'${this.token}',scope:c.scope,expires_in:${this.ttl}})
      }}
    }}}}`,
      })
    })
    await p.context().route('https://www.googleapis.com/**', async (route) => {
      try {
        await this.answer(route)
      } catch (e) {
        this.errors.push(String(e))
        await route.abort().catch(() => {})
      }
    })
  }
  private async answer(route: Route) {
    const req = route.request(),
      url = new URL(req.url())
    const headers = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'authorization,content-type,cache-control,pragma',
      'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,OPTIONS',
    }
    if (req.method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers })
      return
    }
    const respond = (json: unknown, status = 200) => route.fulfill({ json, status, headers })
    this.calls.push(req.method() + ' ' + url.pathname)
    expect(req.headers()['authorization']).toBe('Bearer ' + this.token)
    expect(req.url()).not.toContain(this.token)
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
    if (req.method() === 'GET' && url.pathname.startsWith('/drive/v3/files/')) {
      const file = this.files.get(id)
      if (!file) return respond({}, 404)
      return route.fulfill({
        body: this.badData ? '{' : file.data,
        headers,
        contentType: 'application/json',
      })
    }
    if (req.method() === 'POST' && url.pathname === '/upload/drive/v3/files') {
      const split = req.headers()['content-type'].split('boundary=')[1]
      const chunks = req.postData()!.split('--' + split)
      const meta = JSON.parse(chunks[1].split('\r\n\r\n')[1])
      expect(meta.parents).toEqual(['appDataFolder'])
      const data = chunks[2].split('\r\n\r\n')[1].trim()
      const newId = 'file-' + (this.files.size + 1)
      this.files.set(newId, { id: newId, name: meta.name, version: '1', data })
      this.writes++
      if (this.failAfterWrite) {
        this.failAfterWrite = false
        return route.abort('connectionreset')
      }
      return respond({ id: newId })
    }
    if (req.method() === 'PATCH' && url.pathname.startsWith('/upload/drive/v3/files/')) {
      const file = this.files.get(id)!
      const data = req.postData()!
      expect(file.name).toBe('nianlun-v2-' + JSON.parse(data).drive.writer + '.json')
      file.data = data
      file.version = String(Number(file.version) + 1)
      this.writes++
      if (this.failAfterWrite) {
        this.failAfterWrite = false
        return route.abort('connectionreset')
      }
      return respond({ id })
    }
    throw new Error('Unexpected Google request')
  }
}
