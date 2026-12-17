import type { CapacitorConfig } from '@capacitor/cli'
import { androidApplicationId } from './package.json'
const config: CapacitorConfig = {
  appId: androidApplicationId,
  appName: '年轮',
  webDir: 'dist-android',
  loggingBehavior: 'none',
  android: { allowMixedContent: false },
  plugins: { SystemBars: { insetsHandling: 'native' } },
}
export default config
