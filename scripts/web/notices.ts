import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Plugin } from 'vite'

// Distribute the notices of packages included in the WebView and the PWA.
export function notices(android: boolean): Plugin {
  const packages = [
    'vue',
    '@vue/shared',
    '@vue/reactivity',
    '@vue/runtime-dom',
    '@vue/runtime-core',
    'lucide',
    'idb',
    'zod',
    '@capacitor/core',
    '@capacitor/app',
  ]
  if (android) packages.push('@capacitor/android')
  return {
    name: 'nianlun-notices',
    apply: 'build',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'LICENSE.txt', source: readFileSync('LICENSE') })
      const groups = new Map<string, string[]>()
      for (const name of packages) {
        const from = join('node_modules', name)
        const pkg = JSON.parse(readFileSync(join(from, 'package.json'), 'utf8'))
        const terms = readFileSync(join(from, 'LICENSE'), 'utf8').trim()
        groups.set(terms, [...(groups.get(terms) ?? []), name + ' ' + pkg.version])
      }
      if (android) {
        groups.set(readFileSync('scripts/android/Apache-2.0.txt', 'utf8').trim(), [
          'AndroidX',
          'Kotlin Standard Library',
          'OkHttp',
          'Okio',
        ])
      }
      const source =
        Array.from(groups, ([terms, names]) => names.join(', ') + '\n\n' + terms).join(
          '\n\n------------------------------\n\n',
        ) + '\n'
      const suffixList = android
        ? '\nOkHttp includes the Public Suffix List (Mozilla Public License 2.0).\n' +
          'Source: https://publicsuffix.org/list/\nLicense: https://mozilla.org/MPL/2.0/\n'
        : ''
      this.emitFile({ type: 'asset', fileName: 'THIRD_PARTY.txt', source: source + suffixList })
    },
  }
}
