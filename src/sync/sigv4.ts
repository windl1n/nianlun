import { hex, sha256 } from '../domain/hash'

export interface S3Credentials {
  accessKeyId: string
  secretAccessKey: string
  sessionToken?: string
}

// S3 encodes spaces as %20 and uses the exact encoded key in the canonical URI.
export const encode = (value: string) =>
  encodeURIComponent(value).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase())

const utf8 = new TextEncoder()
async function hmac(key: ArrayBuffer, value: string) {
  const signingKey = await crypto.subtle.importKey(
    'raw',
    key,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  return crypto.subtle.sign('HMAC', signingKey, utf8.encode(value))
}

// Limited to S3 GET and PUT. No presigned URLs or long-lived signing keys.
export async function signS3(
  url: URL,
  region: string,
  credentials: S3Credentials,
  body?: Blob,
  condition?: { name: 'if-match' | 'if-none-match'; value: string },
  now = new Date(),
) {
  const timestamp = now.toISOString().replace(/[:-]|\.\d+/g, '')
  const day = timestamp.slice(0, 8)
  const scope = day + '/' + region + '/s3/aws4_request'
  const hash = await sha256(body ? await body.arrayBuffer() : '')
  const headers = new Headers({
    'x-amz-content-sha256': hash,
    'x-amz-date': timestamp,
  })
  if (credentials.sessionToken) headers.set('x-amz-security-token', credentials.sessionToken)
  if (body) headers.set('content-type', body.type)
  if (condition) headers.set(condition.name, condition.value)
  // Browsers set Host themselves and won't let JavaScript set it.
  const names = ['host', ...headers.keys()].sort()
  const canonicalHeaders = names
    .map((name) => name + ':' + (name === 'host' ? url.host : headers.get(name)!) + '\n')
    .join('')
  const signed = names.join(';')
  const query = Array.from(url.searchParams, ([key, value]) => encode(key) + '=' + encode(value))
    .sort()
    .join('&')
  const canonical = [body ? 'PUT' : 'GET', url.pathname, query, canonicalHeaders, signed, hash].join(
    '\n',
  )
  const toSign = ['AWS4-HMAC-SHA256', timestamp, scope, await sha256(canonical)].join('\n')
  const dateKey = await hmac(utf8.encode('AWS4' + credentials.secretAccessKey).buffer, day)
  const regionKey = await hmac(dateKey, region)
  const serviceKey = await hmac(regionKey, 's3')
  const signingKey = await hmac(serviceKey, 'aws4_request')
  const signature = hex(await hmac(signingKey, toSign))
  headers.set(
    'authorization',
    'AWS4-HMAC-SHA256 Credential=' +
      credentials.accessKeyId +
      '/' +
      scope +
      ', SignedHeaders=' +
      signed +
      ', Signature=' +
      signature,
  )
  return headers
}
