import { staticSite } from './serve.mjs'
export default async function start() {
  const server = staticSite()
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const addr = server.address()
  if (!addr || typeof addr === 'string') throw new Error('Test server did not bind')
  process.env.NIANLUN_TEST_URL = 'http://127.0.0.1:' + addr.port + '/nianlun/'
  return () => {
    server.closeAllConnections()
    server.close()
  }
}
