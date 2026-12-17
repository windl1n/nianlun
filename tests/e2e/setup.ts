import { listenLocal, staticSite } from '../support/serve.mjs'
export default async function start() {
  const server = staticSite()
  const urlBase = await listenLocal(server)
  process.env.NIANLUN_TEST_URL = urlBase + '/nianlun/'
  return () => {
    server.closeAllConnections()
    server.close()
  }
}
