import { Capacitor } from '@capacitor/core'
import { IndexedDriver } from './storage/indexed'
import { AndroidDriver } from './storage/android'
import { Journal } from './domain/journal'
async function start() {
  const driver = Capacitor.isNativePlatform() ? new AndroidDriver() : await IndexedDriver.open()
  const journal = new Journal((await driver.read()).rows)
  document.querySelector('#treediary')!.textContent = '年轮 · ' + journal.entries.length + ' 笔本地记录'
}
void start()
