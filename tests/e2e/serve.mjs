import { createServer } from 'node:http'
import { randomInt } from 'node:crypto'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { extname, join, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'

const mime = {
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.html': 'text/html',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.txt': 'text/plain',
  '.webmanifest': 'application/manifest+json',
}
// On Windows the OS can assign port 6666 to listen(0). Browsers block
// navigation to certain service ports. Bind within the dynamic range,
// retry only address conflicts, and never expose fixtures off loopback.
/** @param {import('node:http').Server} server */
export async function listenLocal(server) {
  for (let attempt = 1; ; attempt++) {
    try {
      const port = randomInt(49152, 65536)
      const ready = once(server, 'listening')
      server.listen(port, '127.0.0.1')
      await ready
      return 'http://127.0.0.1:' + port
    } catch (e) {
      if (attempt >= 16 || !['EADDRINUSE', 'EACCES'].includes(e.code)) throw e
    }
  }
}

export function staticSite(folder = 'dist', base = '/nianlun/', localOnly = false) {
  return createServer(async (req, res) => {
    const path = new URL(req.url, 'http://127.0.0.1').pathname
    const file = resolve(join(folder, path.slice(base.length) || 'index.html'))
    if (!path.startsWith(base) || !file.startsWith(resolve(folder) + sep)) {
      res.writeHead(404).end()
      return
    }
    try {
      const data = await readFile(file)
      if (localOnly) {
        res.setHeader(
          'Content-Security-Policy',
          "script-src 'self' http://127.0.0.1:*; connect-src 'self' http://127.0.0.1:*; frame-src 'none'; form-action 'none'",
        )
      }
      res
        .writeHead(200, {
          'Content-Type': mime[extname(file)] ?? 'application/octet-stream',
          'Cache-Control': 'no-cache',
        })
        .end(data)
    } catch {
      res.writeHead(404).end()
    }
  })
}
if (pathToFileURL(process.argv[1]).href === import.meta.url) staticSite().listen(4187, '127.0.0.1')
