import { ref } from 'vue'
import { native, busy, modal, confirmBox, inform } from './store'
import { setup, inFlight, review } from './sync/controller'
export const offline = ref<'pending' | 'ready' | 'failed' | 'native'>(native ? 'native' : 'pending')
export const canUpdate = ref(false)
export const checking = ref(false)
export const upToDate = ref(false)
interface InstallEvent extends Event {
  prompt(): Promise<void>
}
let install: InstallEvent | undefined
export const canInstall = ref(false)
export async function installApp() {
  if (!install || busy.value || offline.value !== 'ready') return
  const prompt = install
  canInstall.value = false
  install = undefined
  try {
    await prompt.prompt()
  } catch {
    inform('请使用浏览器菜单中的安装选项')
  }
}
let registration: ServiceWorkerRegistration | undefined
let applying = false
const editing = () =>
  busy.value ||
  modal.value ||
  confirmBox.value ||
  inFlight.value ||
  review.value ||
  setup.stage === 'confirm'
let listening = false
let inspection = 0
export async function verifyOffline(repair = false) {
  const worker = registration?.active
  if (!worker || native) return
  const run = ++inspection
  if (repair) offline.value = 'pending'
  const ok = await new Promise<boolean>((resolve) => {
    const channel = new MessageChannel()
    const timer = setTimeout(() => finish(false), repair ? 45000 : 8000)
    function finish(ready: boolean) {
      clearTimeout(timer)
      channel.port1.close()
      resolve(ready)
    }
    channel.port1.onmessage = (message) => finish(message.data === true)
    try {
      worker.postMessage(repair ? 'repair' : 'verify', [channel.port2])
    } catch {
      finish(false)
    }
  })
  if (run === inspection) offline.value = ok ? 'ready' : 'failed'
  return ok
}
function listen(service: ServiceWorkerContainer) {
  if (listening) return
  listening = true
  window.addEventListener('online', () => registration?.update().catch(() => {}))
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault()
    install = event as InstallEvent
    canInstall.value = true
  })
  window.addEventListener('appinstalled', () => {
    install = undefined
    canInstall.value = false
  })
  let controlled = !!service.controller
  service.addEventListener('controllerchange', () => {
    if (controlled) {
      // Only the tab that requested activation may reload itself. Keep all
      // other tabs (including unsaved forms) open until their owner opts in.
      canUpdate.value = true
      if (applying && !editing()) location.reload()
      else if (applying) inform('更新已就绪，完成编辑后请重新打开')
      applying = false
    }
    controlled = !!service.controller
  })
}
export async function registerOffline() {
  if (native) return
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) {
    offline.value = 'failed'
    return
  }
  try {
    const base = import.meta.env.BASE_URL
    const service = navigator.serviceWorker
    listen(service)
    offline.value = 'pending'
    registration = await service.register(base + 'sw.js', { scope: base, updateViaCache: 'none' })
    function track() {
      // WebKit can expose the installing worker as the controller on first
      // visit. An update requires a different active worker to replace.
      const staged = registration?.waiting
      if (staged && registration?.active && registration.active !== staged) canUpdate.value = true
      const worker = registration?.installing
      worker?.addEventListener('statechange', () => {
        if (worker.state === 'installed' && registration?.active && registration.active !== worker)
          canUpdate.value = true
        if (worker.state === 'redundant') {
          if (!registration?.active) offline.value = 'failed'
          else if (!registration?.waiting) inform('更新下载未完成，现有版本可以继续使用')
        }
      })
    }
    registration.addEventListener('updatefound', track)
    track()
    const active = await service.ready
    if (active.scope === new URL(base, location.href).href) await verifyOffline()
  } catch {
    offline.value = 'failed'
  }
}
export async function checkUpdate() {
  if (checking.value || native) return
  checking.value = true
  upToDate.value = false
  try {
    if (!registration || (!registration.active && offline.value === 'failed')) {
      await registerOffline()
      return
    }
    await registration.update()
    if (offline.value === 'failed' && !registration.installing && !registration.waiting) {
      const ok = await verifyOffline(true)
      inform(ok ? '离线资源已恢复' : '暂时无法缓存，请检查网络和浏览器存储空间')
      return
    }
    upToDate.value = !registration.installing && !registration.waiting && !canUpdate.value
    inform(upToDate.value ? '网页已是最新版本' : '有新版本，正在准备更新')
  } catch {
    inform('暂时无法检查更新，请联网后重试')
  } finally {
    checking.value = false
  }
}
export function activateUpdate() {
  if (editing()) {
    inform('请先完成编辑或同步，再更新应用')
    return
  }
  if (!registration?.waiting) {
    location.reload()
    return
  }
  applying = true
  registration.waiting.postMessage('activate')
}
