import { registerPlugin } from '@capacitor/core'
import { uid } from '../domain/model'
import type { Request } from './http'
import { SyncError } from './service'

export const androidDAV = registerPlugin<{
  request(input: {
    id: string
    url: string
    method: string
    headers: Record<string, string>
    body?: string
  }): Promise<{ status: number; text: string; etag?: string }>
  cancel(input: { id: string }): Promise<void>
  networkStatus(): Promise<{ required: boolean; granted: boolean }>
  requestPermissions(): Promise<{ lan: string }>
}>('NianlunWebDAV')

// Use the native client only for WebDAV. The rest of the WebView retains
// browser origin checks and its normal fetch/cookie behaviour.
export const nativeWebDAVRequest: Request = async (url, options) => {
  const id = uid()
  const signal = options.signal
  const body = options.body instanceof Blob ? await options.body.text() : options.body
  if (signal?.aborted) throw new SyncError('cancelled')
  const cancel = () => void androidDAV.cancel({ id }).catch(() => {})
  signal?.addEventListener('abort', cancel, { once: true })
  try {
    const { status, text, etag } = await androidDAV.request({
      id,
      url,
      method: options.method!,
      headers: options.headers as Record<string, string>,
      body: typeof body === 'string' ? body : undefined,
    })
    return new Response(text || null, { status, headers: etag ? { etag } : {} })
  } catch (error) {
    if (error instanceof Error && error.message === 'invalid') throw new SyncError('invalid')
    throw new SyncError('network')
  } finally {
    signal?.removeEventListener('abort', cancel)
  }
}
