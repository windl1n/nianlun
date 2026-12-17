import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { pwa } from './scripts/web/pwa.ts'
import { notices } from './scripts/web/notices.ts'
export default defineConfig(({ mode }) => {
  const android = mode === 'android'
  const base = android ? '/' : process.env.NIANLUN_BASE || '/nianlun/'
  if (!/^\/(?:[a-zA-Z0-9_-][a-zA-Z0-9_.-]*\/)*$/.test(base))
    throw new Error('NIANLUN_BASE 必须为静态站点路径，如 /nianlun/')
  return {
    base,
    // On Windows "localhost" may select an inaccessible IPv6 loopback.
    // Keep the preview port fixed so a restart cannot silently switch journals.
    server: { host: '127.0.0.1' },
    preview: { host: '127.0.0.1', port: 4173, strictPort: true },
    plugins: [vue(), notices(android), !android && pwa(base)],
    build: { outDir: android ? 'dist-android' : 'dist', target: 'es2020' },
  }
})
