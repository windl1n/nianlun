import { Capacitor, registerPlugin } from '@capacitor/core'
import { openDB } from 'idb'
import type { S3Target } from '../sync/s3'
import type { S3Credentials } from '../sync/sigv4'
import type { SealedS3 } from './repository'

export interface S3Login {
  target: S3Target
  credentials: S3Credentials
}

const android = registerPlugin<{
  seal(input: { context: string; plaintext: string }): Promise<SealedS3>
  open(input: SealedS3 & { context: string }): Promise<{ plaintext: string }>
}>('NianlunS3')

// Bind the ciphertext to this deployment and the confirmed storage location.
// Never route a saved credential using the editable address in localStorage.
const context = (owner: string) =>
  'nianlun:s3:v1:' + location.origin + import.meta.env.BASE_URL + ':' + owner
const utf8 = new TextEncoder()
const encode = (bytes: Uint8Array) => btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(''))
const decode = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0))

// A non-extractable key keeps raw keys out of serialized journal data. Scripts
// running on this origin can still use it, so saving is for trusted devices.
async function browserKey(id: string, create: boolean): Promise<CryptoKey> {
  const db = await openDB('nianlun-device-keys', 1, {
    upgrade(db) {
      db.createObjectStore('keys')
    },
  })
  try {
    let key: CryptoKey | undefined = await db.get('keys', id)
    if (!key && create) {
      const generated = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, [
        'encrypt',
        'decrypt',
      ])
      // A second tab may have created the key while generation was pending.
      const tx = db.transaction('keys', 'readwrite')
      if (!(await tx.store.get(id))) await tx.store.add(generated, id)
      await tx.done
      key = await db.get('keys', id)
    }
    if (!key || key.extractable || key.algorithm.name !== 'AES-GCM') throw new Error('key unavailable')
    return key
  } finally {
    db.close()
  }
}

export async function sealS3(login: S3Login, owner: string): Promise<SealedS3> {
  const id = context(owner)
  const plaintext = JSON.stringify({ target: login.target, credentials: login.credentials })
  if (Capacitor.isNativePlatform()) return android.seal({ context: id, plaintext })
  const key = await browserKey(id, true)
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: utf8.encode(id) },
    key,
    utf8.encode(plaintext),
  )
  return { iv: encode(iv), ciphertext: encode(new Uint8Array(encrypted)) }
}

export async function openSavedS3(saved: SealedS3, owner: string): Promise<S3Login> {
  const id = context(owner)
  if (Capacitor.isNativePlatform()) {
    const result = await android.open({ context: id, iv: saved.iv, ciphertext: saved.ciphertext })
    return JSON.parse(result.plaintext)
  }
  const key = await browserKey(id, false)
  const decrypted = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: decode(saved.iv), additionalData: utf8.encode(id) },
    key,
    decode(saved.ciphertext),
  )
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(decrypted))
}
