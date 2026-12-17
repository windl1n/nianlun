import { MAX_BYTES } from '../domain/backup'
import { SyncError, type Problem } from './service'

export type Request = (url: string, options: RequestInit) => Promise<Response>

async function readText(response: Response, limit: number) {
  if (Number(response.headers.get('content-length')) > limit) {
    await response.body?.cancel()
    throw new SyncError('invalid')
  }
  const stream = response.body?.getReader()
  if (!stream) return ''
  const decoder = new TextDecoder('utf-8', { fatal: true })
  const parts: string[] = []
  let size = 0
  for (;;) {
    const { value, done } = await stream.read()
    if (done) break
    size += value.byteLength
    if (size > limit) {
      await stream.cancel()
      throw new SyncError('invalid')
    }
    try {
      parts.push(decoder.decode(value, { stream: true }))
    } catch {
      await stream.cancel()
      throw new SyncError('invalid')
    }
  }
  try {
    return parts.join('') + decoder.decode()
  } catch {
    throw new SyncError('invalid')
  }
}

// Only accept the configured service origin. Never forward credentials or
// signed requests through redirects. Keep the timeout active through the body.
export async function request(
  send: Request,
  origin: string,
  signal: AbortSignal,
  url: string,
  init: RequestInit,
  problem: (status: number, text: string) => Problem,
  limit = 1024 * 1024,
) {
  if (signal.aborted) throw new SyncError('cancelled')
  const target = new URL(url)
  if (target.origin !== origin || target.username || target.password) throw new SyncError('invalid')
  const controller = new AbortController()
  const abort = () => controller.abort()
  signal.addEventListener('abort', abort, { once: true })
  const timeout = setTimeout(abort, init.body || limit === MAX_BYTES ? 120000 : 30000)
  try {
    const response = await send(url, {
      ...init,
      signal: controller.signal,
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
    })
    const text = await readText(response, response.ok ? limit : 64000)
    if (signal.aborted) throw new SyncError('cancelled')
    if (controller.signal.aborted) throw new SyncError('network')
    if (!response.ok) throw new SyncError(problem(response.status, text))
    return { text, status: response.status, headers: response.headers }
  } catch (e) {
    if (signal.aborted) throw new SyncError('cancelled')
    if (e instanceof SyncError) throw e
    throw new SyncError('network')
  } finally {
    clearTimeout(timeout)
    signal.removeEventListener('abort', abort)
  }
}
