import { createServer } from 'node:http'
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

export function staticSite(folder, base = '/nianlun/', headers = {}) {
  return createServer(async (req, res) => {
    if (!['GET', 'HEAD'].includes(req.method)) return res.writeHead(405).end()
    let url
    try {
      url = new URL(req.url, 'http://127.0.0.1')
    } catch {
      res.writeHead(400).end()
      return
    }
    const path = url.pathname
    if (base !== '/' && (path === '/' || path === base.slice(0, -1))) {
      res.writeHead(302, { Location: base + url.search }).end()
      return
    }
    const file = resolve(join(folder, path.slice(base.length) || 'index.html'))
    if (!path.startsWith(base) || !file.startsWith(resolve(folder) + sep)) {
      res.writeHead(404).end()
      return
    }
    try {
      const data = await readFile(file)
      res
        .writeHead(200, {
          'Content-Type': mime[extname(file)] ?? 'application/octet-stream',
          // Nix store files all have the same modification time. A 304 based on
          // that time could prevent an installed PWA from ever seeing an update.
          'Cache-Control': 'no-cache',
          'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
          'X-Content-Type-Options': 'nosniff',
          ...headers,
        })
        .end(data)
    } catch {
      res.writeHead(404).end()
    }
  })
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const site = staticSite(process.argv[2] ?? 'dist')
  site.on('error', (error) => {
    console.error(error.code === 'EADDRINUSE' ? '端口 4173 已占用，请先停止原来的预览。' : error.message)
    process.exitCode = 1
  })
  site.listen(4173, '127.0.0.1', () => console.log('年轮 · http://localhost:4173/nianlun/'))
}
