import { staticSite as serve } from '../../scripts/web/serve.mjs'
import { randomInt } from 'node:crypto'
import { once } from 'node:events'
import { pathToFileURL } from 'node:url'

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
  const restricted = {
    'Content-Security-Policy':
      "script-src 'self' http://127.0.0.1:*; connect-src 'self' http://127.0.0.1:*; frame-src 'none'; form-action 'none'",
  }
  return serve(folder, base, localOnly ? restricted : {})
}
if (pathToFileURL(process.argv[1]).href === import.meta.url) staticSite().listen(4187, '127.0.0.1')
