import { readFileSync, readdirSync, lstatSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import assert from 'node:assert/strict'

const native = process.argv.includes('--android')
const dir = native ? 'dist-android' : 'dist'
const base = native ? '/' : process.env.NIANLUN_BASE || '/nianlun/'
const read = (path) => readFileSync(join(dir, path), 'utf8')
const files = []
function inspect(prefix = '') {
  for (const leaf of readdirSync(join(dir, prefix)).sort()) {
    const name = prefix + leaf
    const stat = lstatSync(join(dir, name))
    assert(!stat.isSymbolicLink(), 'Unexpected link in build')
    if (stat.isDirectory()) {
      assert.equal(name, 'assets', 'Unexpected output folder')
      inspect(name + '/')
      continue
    }
    assert(stat.isFile() && stat.nlink === 1, 'Unexpected linked file')
    files.push(name)
  }
}
inspect()
const required = [
  'index.html',
  'icon.svg',
  'icon-180.png',
  'icon-192.png',
  'icon-512.png',
  'maskable-512.png',
  'LICENSE.txt',
  'THIRD_PARTY.txt',
]
if (!native) required.push('sw.js', 'manifest.webmanifest')
for (const file of required) assert(files.includes(file), 'Missing asset ' + file)
assert.equal(read('LICENSE.txt'), readFileSync('LICENSE', 'utf8'), 'Project license mismatch')
const valid = /^assets\/[A-Za-z0-9_-]+-[A-Za-z0-9_-]{8,}\.(css|js)$/
for (const file of files) {
  assert(required.includes(file) || valid.test(file), 'Unexpected file in release directory')
  if (!file.endsWith('.png')) {
    const text = read(file)
    if (file.endsWith('.js'))
      assert(
        !/android:candidate|test:avd|tests\/android\/|npm run android:sync/.test(text),
        'Development scripts in build',
      )
    assert(
      !/-----BEGIN [A-Z ]*PRIVATE KEY-----|\bGOCSPX-[\w-]{15,}|\bya29\.[A-Za-z0-9_-]{25,}|github_pat_[A-Za-z0-9_]{20,}|"application"\s*:\s*"nianlun"\s*,\s*"format"\s*:/.test(
        text,
      ),
      'Private data indicator in output',
    )
  }
}
const html = read('index.html')
const refs = Array.from(html.matchAll(/(?:src|href)="([^"]+)"/g), (m) => m[1])
assert(refs.some((url) => url.endsWith('.js')) && refs.some((url) => url.endsWith('.css')))
for (const url of refs)
  assert(
    url.startsWith(base) && files.includes(url.slice(base.length)),
    'Entry references unexpected URL',
  )
if (!native) {
  const manifest = JSON.parse(read('manifest.webmanifest'))
  assert.equal(manifest.id, base, 'Installation id must match the deployed path')
  assert.equal(manifest.start_url, './')
  assert.equal(manifest.scope, './')
  assert(manifest.icons.every((icon) => files.includes(icon.src)))
  const worker = read('sw.js')
  const match = /^const VERSION="([a-f0-9]{20})",ASSETS=(\[.*\])\nconst INTEGRITY=(\[.*\])\n/.exec(
    worker,
  )
  assert(match, 'Missing service worker manifest')
  const assets = files.filter((file) => file !== 'sw.js')
  assert.deepEqual(JSON.parse(match[2]), assets)
  const hash = createHash('sha256').update(base).update(worker.slice(match[0].length))
  const integrity = assets.map((file) => {
    const data = readFileSync(join(dir, file))
    hash.update(file).update(data)
    return 'sha256-' + createHash('sha256').update(data).digest('base64')
  })
  assert.deepEqual(JSON.parse(match[3]), integrity, 'Invalid integrity metadata')
  assert.equal(hash.digest('hex').slice(0, 20), match[1], 'Inconsistent offline fingerprint')
}
console.log('Checked ' + files.length + ' static files in ' + dir + ' for ' + base)
