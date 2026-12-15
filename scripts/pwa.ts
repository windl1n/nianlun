import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, writeFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { Plugin } from 'vite'

function files(dir: string, prefix = ''): string[] {
  return readdirSync(dir)
    .sort()
    .flatMap((name) => {
      const key = prefix + name
      return statSync(join(dir, name)).isDirectory() ? files(join(dir, name), key + '/') : [key]
    })
}
// The assets and the worker have one build fingerprint. No runtime request or
// OAuth response is ever added to the offline cache.
export function pwa(base: string): Plugin {
  return {
    name: 'nianlun-offline',
    apply: 'build',
    transformIndexHtml() {
      return [
        { tag: 'link', attrs: { rel: 'manifest', href: base + 'manifest.webmanifest' } },
        { tag: 'link', attrs: { rel: 'apple-touch-icon', href: base + 'icon-180.png' } },
      ]
    },
    writeBundle(options) {
      const dir = options.dir!
      const manifest = {
        // An id is resolved relative to the origin of start_url, unlike scope.
        // Include the repository path so sibling Pages sites have distinct ids.
        id: base,
        scope: './',
        name: '年轮 · 时间手记',
        short_name: '年轮',
        lang: 'zh-CN',
        description: '记录时间与进度，用年轮回顾长期投入。',
        start_url: './',
        display: 'standalone',
        theme_color: '#324a7e',
        background_color: '#f4f6fb',
        icons: [192, 512]
          .map((size) => ({
            src: 'icon-' + size + '.png',
            type: 'image/png',
            sizes: size + 'x' + size,
            purpose: 'any',
          }))
          .concat({ src: 'maskable-512.png', type: 'image/png', sizes: '512x512', purpose: 'maskable' }),
      }
      writeFileSync(join(dir, 'manifest.webmanifest'), JSON.stringify(manifest, null, 2))
      const assets = files(dir).filter((name) => name !== 'sw.js')
      const worker = readFileSync('scripts/service-worker.js', 'utf8')
      const hash = createHash('sha256').update(base).update(worker)
      const integrity = assets.map((file) => {
        const data = readFileSync(join(dir, file))
        hash.update(file).update(data)
        return 'sha256-' + createHash('sha256').update(data).digest('base64')
      })
      const version = hash.digest('hex').slice(0, 20)
      writeFileSync(
        join(dir, 'sw.js'),
        'const VERSION=' +
          JSON.stringify(version) +
          ',ASSETS=' +
          JSON.stringify(assets) +
          '\nconst INTEGRITY=' +
          JSON.stringify(integrity) +
          '\n' +
          worker,
      )
    },
  }
}
