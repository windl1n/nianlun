import { z } from '../domain/schema'
import { normalizeTarget } from '../sync/s3'
import { normalizeWebDAV } from '../sync/webdav'
import type { Login } from './credentials'
import { encode, decode } from './credentials'

// The portable file has its own key. No device keys, journal contents or
// connection state cross this boundary. Version 1 fixes the KDF cost.
export const MAX_CREDENTIAL_BYTES = 256 * 1024
export const MIN_PASSPHRASE = 10
const application = 'nianlun-credentials'
const format = 1
const utf8 = new TextEncoder()
const additionalData = utf8.encode(application + ':v' + format)
const envelope = z.strictObject({
  application: z.literal(application),
  format: z.literal(format),
  salt: z.string().length(24),
  iv: z.string().length(16),
  ciphertext: z.string().min(24),
})
const text = z.string()
const loginSchema = z.discriminatedUnion('provider', [
  z.strictObject({
    provider: z.literal('s3'),
    target: z.strictObject({
      endpoint: text,
      region: text,
      bucket: text,
      prefix: text,
      pathStyle: z.boolean(),
    }),
    credentials: z.strictObject({
      accessKeyId: text,
      secretAccessKey: text,
      sessionToken: text.optional(),
    }),
  }),
  z.strictObject({
    provider: z.literal('webdav'),
    target: z.strictObject({ endpoint: text, folder: text }),
    credentials: z.strictObject({ username: text, password: text }),
  }),
])

async function derive(passphrase: string, salt: Uint8Array<ArrayBuffer>) {
  const material = await crypto.subtle.importKey('raw', utf8.encode(passphrase), 'PBKDF2', false, [
    'deriveKey',
  ])
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 600000 },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}

export async function exportCredentials(login: Login, passphrase: string) {
  if (passphrase.trim().length < MIN_PASSPHRASE) throw new Error('short passphrase')
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const key = await derive(passphrase, salt)
  const data = utf8.encode(JSON.stringify(loginSchema.parse(login)))
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData }, key, data)
  const output = JSON.stringify({
    application,
    format,
    salt: encode(salt),
    iv: encode(iv),
    ciphertext: encode(new Uint8Array(encrypted)),
  })
  if (output.length > MAX_CREDENTIAL_BYTES) throw new Error('file too large')
  return output
}

function bytes(encoded: string) {
  const decoded = decode(encoded)
  if (encode(decoded) !== encoded) throw new Error('invalid encoding')
  return decoded
}

export async function importCredentials(input: string, passphrase: string): Promise<Login> {
  if (input.length > MAX_CREDENTIAL_BYTES) throw new Error('file too large')
  const file = envelope.parse(JSON.parse(input))
  const salt = bytes(file.salt)
  const iv = bytes(file.iv)
  if (salt.length !== 16 || iv.length !== 12) throw new Error('invalid header')
  const ciphertext = bytes(file.ciphertext)
  const key = await derive(passphrase, salt)
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData }, key, ciphertext)
  const login = loginSchema.parse(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(plain)))
  return login.provider === 's3'
    ? { ...login, target: normalizeTarget(login.target) }
    : { provider: 'webdav', ...normalizeWebDAV(login.target, login.credentials) }
}
