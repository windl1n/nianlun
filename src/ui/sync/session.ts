import type { Head, Provider, SealedCredentials, Snapshot } from '../../storage/repository'
import { openSaved, type Login } from '../../storage/credentials'
import { openS3 } from '../../sync/s3'
import { openWebDAV } from '../../sync/webdav'
import { nativeWebDAVRequest } from '../../sync/android'
import { binding, ensureOwner, SyncError, type Account, type Cloud } from '../../sync/service'
import { inform, native } from '../store'
import { saveTarget } from './settings'

export type Connection = Login & { remember?: boolean; persist: boolean }
export interface Session {
  cloud: Cloud & Account
  head: Head
  pending?: Login
  saved?: SealedCredentials
  createFolder?: (signal: AbortSignal) => Promise<void>
}

// Construct and validate an endpoint without contacting it.
export function openCloud(input: Login) {
  return input.provider === 's3'
    ? openS3(input.target, input.credentials)
    : openWebDAV(input.target, input.credentials, native ? nativeWebDAVRequest : fetch)
}

export async function openSession(
  base: Snapshot,
  provider: Provider,
  signal: AbortSignal,
  login: Connection | undefined,
  resumeSaved: boolean,
): Promise<Session | undefined> {
  const { saved, owner } = binding(base.head, provider)
  let input: Login
  if (login) input = login
  else {
    if (!saved || !owner) throw new SyncError('vault')
    try {
      input = await openSaved(saved, provider, owner)
    } catch {
      throw new SyncError('vault')
    }
  }
  if (signal.aborted) return
  const cloud = await openCloud(input)
  if (!login?.persist && owner && cloud.owner !== owner) throw new SyncError('wrong-account')
  ensureOwner(base, cloud.owner, cloud.provider)
  const create = !resumeSaved && (await cloud.probe(signal)) === 'create'
  if (signal.aborted) return
  if (login?.provider === 's3' && !saveTarget(login.remember ? login.target : null))
    inform('无法保存地址偏好，本次仍可同步')
  return {
    cloud,
    head: base.head,
    saved: login ? undefined : saved,
    pending: login?.persist ? input : undefined,
    createFolder: create && cloud.provider === 'webdav' ? cloud.createFolder : undefined,
  }
}
