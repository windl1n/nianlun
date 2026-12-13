import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { pwa } from './scripts/pwa.ts'
import { notices } from './scripts/notices.ts'
export default defineConfig(({ mode }) => {
  const android = mode === 'android'
  const base = android ? '/' : process.env.NIANLUN_BASE || '/nianlun/'
  if (!/^\/(?:[a-zA-Z0-9_-][a-zA-Z0-9_.-]*\/)*$/.test(base))
    throw new Error('NIANLUN_BASE 必须为静态站点路径，如 /nianlun/')
  return {
    base,
    plugins: [vue(), notices(android), !android && pwa(base)],
    build: { outDir: android ? 'dist-android' : 'dist', target: 'es2020' },
  }
})
