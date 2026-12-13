import { defineConfig, loadEnv } from 'vite'
import vue from '@vitejs/plugin-vue'
import { pwa } from './scripts/pwa.ts'
import { notices } from './scripts/notices.ts'
export default defineConfig(({ mode }) => {
  const android = mode === 'android'
  const id = loadEnv(mode, process.cwd(), 'VITE_GOOGLE_CLIENT_ID').VITE_GOOGLE_CLIENT_ID?.trim()
  if (id && !/^\d+(?:-[a-zA-Z0-9_-]+)?\.apps\.googleusercontent\.com$/.test(id))
    throw new Error('VITE_GOOGLE_CLIENT_ID 只能填写公开的 Google Web 客户端 ID')
  const base = android ? '/' : process.env.NIANLUN_BASE || '/nianlun/'
  if (!/^\/(?:[a-zA-Z0-9_-][a-zA-Z0-9_.-]*\/)*$/.test(base))
    throw new Error('NIANLUN_BASE 必须为静态站点路径，如 /nianlun/')
  return {
    base,
    ...(android ? { define: { 'import.meta.env.VITE_GOOGLE_CLIENT_ID': 'undefined' } } : {}),
    plugins: [vue(), notices(android), !android && pwa(base)],
    build: { outDir: android ? 'dist-android' : 'dist', target: 'es2020' },
  }
})
