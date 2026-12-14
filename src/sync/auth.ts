import { Capacitor, registerPlugin } from '@capacitor/core'
import { driveScope } from './drive'
import { validGoogleId } from './googleId'
import { SyncError } from './service'

const native = Capacitor.isNativePlatform()
const system = registerPlugin<{
  authorize(options: { interactive: boolean; selectAccount: boolean }): Promise<{ token: string }>
  clear(): Promise<void>
}>('NianlunDriveAuth')

interface Reply {
  access_token?: string
  scope?: string
  expires_in?: number
  error?: string
}
interface Google {
  accounts?: {
    oauth2?: {
      initTokenClient(config: {
        client_id: string
        scope: string
        include_granted_scopes: boolean
        callback: (response: Reply) => void
        error_callback: (error: { type: string }) => void
      }): { requestAccessToken(options: { prompt: string }): void }
    }
  }
}
const sdk = () => (window as Window & { google?: Google }).google?.accounts?.oauth2
export const hasSdk = () => native || typeof sdk()?.initTokenClient === 'function'
export async function prepareGoogle(clientId: string, signal: AbortSignal) {
  if (!native && !validGoogleId(clientId)) throw new SyncError('configuration')
  if (hasSdk()) return
  if (signal.aborted) throw new SyncError('cancelled')
  await new Promise<void>((resolve, reject) => {
    const script = document.createElement('script')
    const cancel = () => finish(new SyncError('cancelled'))
    const timer = setTimeout(() => finish(new SyncError('google-script')), 15000)
    function finish(error?: Error) {
      clearTimeout(timer)
      signal.removeEventListener('abort', cancel)
      script.onerror = script.onload = null
      if (error) {
        script.remove()
        reject(error)
      } else resolve()
    }
    signal.addEventListener('abort', cancel, { once: true })
    script.async = true
    if (location.origin.startsWith('http://localhost:'))
      script.referrerPolicy = 'no-referrer-when-downgrade'
    script.src = 'https://accounts.google.com/gsi/client'
    script.onload = () => finish(hasSdk() ? undefined : new SyncError('google-script'))
    script.onerror = () => finish(new SyncError('google-script'))
    document.head.append(script)
  })
}

interface Grant {
  token: string
  expiresAt: number
}
// Keep retries synchronous with the click if the first SDK load outlasted browser activation.
export async function authorize(
  clientId: string,
  signal: AbortSignal,
  mode: 'choose' | 'resume' | 'silent',
): Promise<Grant> {
  if (signal.aborted) throw new SyncError('cancelled')
  if (native) {
    try {
      const { token } = await system.authorize({
        interactive: mode !== 'silent',
        selectAccount: mode === 'choose',
      })
      if (signal.aborted) {
        forgetGoogle()
        throw new SyncError('cancelled')
      }
      // Play services manages the cache. On a Drive 401 we invalidate the
      // rejected token and request a fresh one, without forcing the chooser.
      return { token, expiresAt: Infinity }
    } catch (error) {
      const code = (error as Error).message
      if (
        code === 'unavailable' ||
        code === 'expired' ||
        code === 'cancelled' ||
        code === 'configuration' ||
        code === 'busy' ||
        code === 'network'
      )
        throw new SyncError(code)
      throw new SyncError('denied')
    }
  }
  if (mode === 'silent') throw new SyncError('expired')
  const google = sdk()
  if (!google || !validGoogleId(clientId)) throw new SyncError('configuration')
  return new Promise<Grant>((resolve, reject) => {
    const cancel = () => finish(new SyncError('cancelled'))
    const timer = setTimeout(() => finish(new SyncError('unavailable')), 180_000)
    function finish(result: Grant | SyncError) {
      clearTimeout(timer)
      signal.removeEventListener('abort', cancel)
      if (result instanceof SyncError) reject(result)
      else resolve(result)
    }
    signal.addEventListener('abort', cancel, { once: true })
    try {
      const client = google.initTokenClient({
        client_id: clientId,
        scope: driveScope,
        include_granted_scopes: false,
        callback: (reply) => {
          if (reply.error || !reply.access_token || !reply.scope?.split(/\s+/).includes(driveScope)) {
            const misconfigured = [
              'invalid_client',
              'unauthorized_client',
              'origin_mismatch',
              'redirect_uri_mismatch',
              'invalid_scope',
            ].includes(reply.error ?? '')
            finish(new SyncError(misconfigured ? 'configuration' : 'denied'))
            return
          }
          const seconds = Number(reply.expires_in ?? 2700)
          if (!Number.isFinite(seconds) || seconds <= 0) {
            finish(new SyncError('expired'))
            return
          }
          finish({
            token: reply.access_token,
            expiresAt: Date.now() + Math.min(seconds * 1000 - Math.min(seconds * 50, 30000), 2147483647),
          })
        },
        error_callback: (error) =>
          finish(new SyncError(error.type === 'popup_closed' ? 'cancelled' : 'unavailable')),
      })
      client.requestAccessToken({ prompt: mode === 'choose' ? 'select_account' : '' })
    } catch {
      finish(new SyncError('configuration'))
    }
  })
}
export async function forgetGoogle() {
  if (native) await system.clear().catch(() => {})
}
