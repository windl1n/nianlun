// Reuse the real browser scenarios. Copy only their named downloads after all
// checks have passed, never a personal database or an emulator's Downloads folder.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { globSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'

const results = 'artifacts/sample-results'
const output = 'artifacts/samples'
const files = ['piano-40', 'week-170', 'prototype-v1', 'migrated-v2']
const digest = (data) => createHash('sha256').update(data).digest('hex')
execFileSync(
  process.execPath,
  [
    'node_modules/@playwright/test/cli.js',
    'test',
    '--workers=1',
    '--output',
    results,
    '--grep',
    '练琴两笔、断网关闭重开|七笔原始记录与|直接下载原型导出文件',
  ],
  {
    env: { ...process.env, NIANLUN_SAMPLES: '1', NIANLUN_TEST_AVD: '0' },
    stdio: 'inherit',
    windowsHide: true,
  },
)

const samples = files.map((slug) => {
  const name = 'sample-' + slug + '.json'
  const found = globSync(results + '/*/' + name)
  assert.equal(found.length, 1, 'Expected one fresh download for ' + name)
  const data = readFileSync(found[0])
  const { sha256, ...doc } = JSON.parse(data.toString('utf8'))
  assert.equal(doc.application, 'nianlun')
  assert.equal(doc.format, slug === 'prototype-v1' ? 1 : 2)
  assert.ok(!('s3' in doc || 'webdav' in doc))
  if (doc.format === 2) assert.equal(digest(JSON.stringify(doc)), sha256)
  return { name, data }
})
mkdirSync(output, { recursive: true })
for (const { name, data } of samples) writeFileSync(join(output, name), data)
writeFileSync(
  join(output, 'SHA256SUMS.txt'),
  samples.map(({ name, data }) => digest(data) + '  ' + name + '\n').join(''),
)
console.log('Verified and saved', samples.length, 'fictional backups in', output)
