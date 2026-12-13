import { Capacitor, registerPlugin } from '@capacitor/core'
import { driveScope } from './drive'
import { SyncError } from './service'

const native = Capacitor.isNativePlatform()
const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID?.trim()
export const configured = native || !!clientId
const system = registerPlugin<{
  authorize(): Promise<{ token: string }>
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
export const hasSdk = () => native || !!sdk()
export async function prepareGoogle(signal: AbortSignal) {
  if (!configured) throw new SyncError('configuration')
  if (hasSdk()) return
  if (signal.aborted) throw new SyncError('cancelled')
  await new Promise<void>((resolve, reject) => {
    const script = document.createElement('script')
    const cancel = () => finish(new SyncError('cancelled'))
    const timer = setTimeout(() => finish(new SyncError('network')), 15000)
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
    script.src = 'https://accounts.google.com/gsi/client'
    script.onload = () => finish(sdk() ? undefined : new SyncError('configuration'))
    script.onerror = () => finish(new SyncError('network'))
    document.head.append(script)
  })
}

interface Grant {
  token: string
  expiresAt: number
}
// This function must run directly in the user gesture. No silent Google login,
// refresh token or server-side secret is necessary.
export async function authorize(signal: AbortSignal): Promise<Grant> {
  if (signal.aborted) throw new SyncError('cancelled')
  if (native) {
    try {
      const { token } = await system.authorize()
      if (signal.aborted) {
        forgetGoogle()
        throw new SyncError('cancelled')
      }
      return { token, expiresAt: Date.now() + 45 * 60_000 }
    } catch (error) {
      const code = (error as Error).message
      if (
        code === 'unavailable' ||
        code === 'cancelled' ||
        code === 'configuration' ||
        code === 'busy' ||
        code === 'network'
      )
        throw new SyncError(code)
      throw new SyncError('denied')
    }
  }
  const google = sdk()
  if (!google || !clientId) throw new SyncError('configuration')
  return new Promise<Grant>((resolve, reject) => {
    const cancel = () => finish(new SyncError('cancelled'))
    const timer = setTimeout(cancel, 180_000)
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
            finish(new SyncError(reply.error === 'invalid_client' ? 'configuration' : 'denied'))
            return
          }
          const seconds = Number(reply.expires_in ?? 2700)
          if (!Number.isFinite(seconds) || seconds <= 0) {
            finish(new SyncError('expired'))
            return
          }
          finish({
            token: reply.access_token,
            expiresAt: Date.now() + Math.min(seconds * 950, 3_300_000),
          })
        },
        error_callback: (error) =>
          finish(new SyncError(error.type === 'popup_closed' ? 'cancelled' : 'unavailable')),
      })
      client.requestAccessToken({ prompt: 'select_account' })
    } catch {
      finish(new SyncError('configuration'))
    }
  })
}
export function forgetGoogle() {
  if (native) void system.clear().catch(() => {})
}
