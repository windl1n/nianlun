import { defineConfig, loadEnv } from 'vite'
import vue from '@vitejs/plugin-vue'
import { pwa } from './scripts/pwa.ts'
import { notices } from './scripts/notices.ts'
import { nianlunWebClientId, validGoogleId } from './src/sync/googleId.ts'
export default defineConfig(({ mode }) => {
  const android = mode === 'android'
  const id =
    loadEnv(mode, process.cwd(), 'VITE_GOOGLE_CLIENT_ID').VITE_GOOGLE_CLIENT_ID?.trim() ||
    nianlunWebClientId
  if (!validGoogleId(id)) throw new Error('VITE_GOOGLE_CLIENT_ID 只能填写公开的 Google Web 客户端 ID')
  const base = android ? '/' : process.env.NIANLUN_BASE || '/nianlun/'
  if (!/^\/(?:[a-zA-Z0-9_-][a-zA-Z0-9_.-]*\/)*$/.test(base))
    throw new Error('NIANLUN_BASE 必须为静态站点路径，如 /nianlun/')
  return {
    base,
    // On Windows "localhost" may select an inaccessible IPv6 loopback.
    // Keep the preview port fixed so a restart cannot silently switch journals.
    server: { host: '127.0.0.1' },
    preview: { host: '127.0.0.1', port: 4173, strictPort: true },
    define: { 'import.meta.env.VITE_GOOGLE_CLIENT_ID': android ? 'undefined' : JSON.stringify(id) },
    plugins: [vue(), notices(android), !android && pwa(base)],
    build: { outDir: android ? 'dist-android' : 'dist', target: 'es2020' },
  }
})
