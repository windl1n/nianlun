// A loopback-only, in-memory WebDAV collection shared by browser and emulator
// tests. Faults are injected here, never in the app's network layer.
import { createServer } from 'node:http'
import { listenLocal } from './serve.mjs'

export class TestDAV {
  username = '合奏@example.test'
  password = 'fictional:单独的应用密码'
  folder = '练琴 + 月轮'
  endpoint = ''
  exists = false
  files = new Map()
  calls = []
  errors = []
  writes = 0
  fault = ''
  status = 0
  server = createServer((req, res) => {
    this.respond(req, res).catch(() => {
      this.errors.push('Test handler failed')
      res.destroy()
    })
  })
  async start() {
    this.endpoint = (await listenLocal(this.server)) + '/dav/'
  }
  stop() {
    this.server.closeAllConnections()
    this.server.close()
  }
  get directory() {
    return '/dav/' + encodeURIComponent(this.folder) + '/'
  }
  async respond(req, res) {
    const { method, headers, url } = req
    const send = (status, text = '') => res.writeHead(status).end(text)
    res.setHeader('Access-Control-Allow-Origin', headers.origin || '*')
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Authorization, Depth, Content-Type, If-Match, If-None-Match',
    )
    res.setHeader('Access-Control-Allow-Methods', 'PROPFIND, MKCOL, GET, PUT')
    res.setHeader('Access-Control-Expose-Headers', 'ETag')
    if (method === 'OPTIONS') return send(204)
    const parent = url === '/dav/'
    const name = parent ? '' : url.slice(this.directory.length)
    this.calls.push(method + (headers.depth ? ' ' + headers.depth : '') + (parent ? ' parent' : ''))
    if (
      !parent &&
      (!url.startsWith(this.directory) || (name && !/^nianlun-v2-[a-f0-9]{32}\.json$/.test(name)))
    ) {
      this.errors.push('Request outside selected folder')
      return send(400)
    }
    const auth = 'Basic ' + Buffer.from(this.username + ':' + this.password).toString('base64')
    if (headers.authorization !== auth) return send(401)
    if (headers.cookie || headers.referer) this.errors.push('Unexpected request metadata')
    if (this.status) return send(this.status)
    if (method === 'MKCOL') {
      if (this.exists) return send(405)
      this.exists = true
      return send(201)
    }
    if (!parent && !this.exists) return send(404)
    const tag = (item) => '"revision-' + item.revision + '"'
    if (method === 'PROPFIND') {
      if (name || !['0', '1'].includes(headers.depth)) return send(400)
      res.setHeader('Content-Type', 'application/xml')
      const path = parent ? '/dav/' : this.directory
      const entry = (href, props, code = 200) =>
        '<d:response><d:href>' +
        href +
        '</d:href><d:propstat><d:prop><d:resourcetype>' +
        (href === path ? '<d:collection/>' : '') +
        '</d:resourcetype>' +
        props +
        '</d:prop><d:status>HTTP/1.1 ' +
        code +
        ' Status</d:status></d:propstat>' +
        '<d:propstat><d:prop><d:unknown/></d:prop><d:status>HTTP/1.1 404 Not Found</d:status></d:propstat></d:response>'
      let xml = this.fault === 'missing-root' ? '' : entry(path, '')
      if (headers.depth === '1') {
        xml += entry(path + 'unrelated.txt', '')
        for (const [key, item] of this.files) {
          const href =
            this.fault === 'absolute' ? new URL(this.endpoint).origin + path + key : path + key
          const etag = this.fault === 'weak' ? 'W/' + tag(item) : tag(item)
          xml += entry(
            href,
            '<d:getetag>' +
              etag +
              '</d:getetag><d:getcontentlength>' +
              Buffer.byteLength(item.text) +
              '</d:getcontentlength>',
          )
        }
        const valid = 'nianlun-v2-' + 'a'.repeat(32) + '.json'
        if (this.fault === 'foreign') xml += entry('https://elsewhere.example.test/' + valid, '')
        if (this.fault === 'traversal') xml += entry(path + '%2E%2E/' + valid, '')
        if (this.fault === 'future') xml += entry(path + 'nianlun-v3-example.json', '')
        if (this.fault === 'oversize')
          xml += entry(path + valid, '<d:getcontentlength>67108865</d:getcontentlength>')
        if (this.fault === 'duplicate') xml += entry(path, '')
        if (this.fault === 'incomplete') xml += entry(path + valid, '', 403)
      }
      return send(
        207,
        (this.fault === 'doctype' ? '<!DOCTYPE x>' : '') +
          '<d:multistatus xmlns:d="DAV:">' +
          xml +
          '</d:multistatus>',
      )
    }
    const current = this.files.get(name)
    if (method === 'GET') {
      if (!current) return send(404)
      if (this.fault !== 'weak') res.setHeader('ETag', tag(current))
      const damaged = this.fault === 'corrupt'
      return send(200, damaged ? current.text.replace('original', 'broken') : current.text)
    }
    if (method !== 'PUT') return send(405)
    if (this.fault === 'precondition') return send(412)
    if (
      current
        ? headers['if-match'] !== (this.fault === 'weak' ? '*' : tag(current))
        : headers['if-none-match'] !== '*'
    ) {
      this.errors.push('Missing or stale precondition')
      return send(412)
    }
    const parts = []
    for await (const chunk of req) parts.push(chunk)
    const text = Buffer.concat(parts).toString('utf8')
    if (this.fault === 'fake-success') return send(200, '<html>Sign in</html>')
    this.files.set(name, { text, revision: ++this.writes })
    if (this.fault === 'replay') return send(412)
    if (this.fault === 'drop') {
      this.fault = ''
      // Partial headers/body prevent the browser from transparently repeating
      // this PUT. The separate replay case covers a retried conditional PUT.
      res.writeHead(201, { 'Content-Length': 50 })
      res.write('partial', () => res.destroy())
      return
    }
    return send(current ? 204 : 201)
  }
}
