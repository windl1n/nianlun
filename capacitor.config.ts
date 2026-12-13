import type { CapacitorConfig } from '@capacitor/cli'
const config: CapacitorConfig = {
  appId: 'app.nianlun.trial',
  appName: '年轮',
  webDir: 'dist-android',
  loggingBehavior: 'none',
  android: { allowMixedContent: false },
  plugins: { SystemBars: { insetsHandling: 'native' } },
}
export default config
