import { ref } from 'vue'
import { native, busy, modal, confirmBox, inform } from './store'
export const offline = ref<'pending' | 'ready' | 'failed' | 'native'>(native ? 'native' : 'pending')
export const canUpdate = ref(false)
let registration: ServiceWorkerRegistration | undefined
let applying = false
export async function registerOffline() {
  if (native) return
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) {
    offline.value = 'failed'
    return
  }
  try {
    const base = import.meta.env.BASE_URL
    const service = navigator.serviceWorker
    service.addEventListener('controllerchange', () => {
      if (applying && !busy.value && !modal.value && !confirmBox.value) location.reload()
      else if (applying) inform('更新已就绪，完成编辑后请重新打开')
    })
    registration = await service.register(base + 'sw.js', { scope: base, updateViaCache: 'none' })
    function track() {
      if (registration?.waiting && service.controller) canUpdate.value = true
      const worker = registration?.installing
      worker?.addEventListener('statechange', () => {
        if (worker.state === 'installed' && service.controller) canUpdate.value = true
        if (worker.state === 'redundant' && !service.controller) offline.value = 'failed'
      })
    }
    registration.addEventListener('updatefound', track)
    track()
    const active = await service.ready
    if (active.scope === new URL(base, location.href).href) offline.value = 'ready'
    window.addEventListener('online', () => registration?.update().catch(() => {}))
  } catch {
    offline.value = 'failed'
  }
}
export async function checkUpdate() {
  try {
    if (!registration) {
      await registerOffline()
      return
    }
    await registration.update()
    inform(registration.installing || registration.waiting ? '有新版本，正在准备更新' : '已检查更新')
  } catch {
    inform('暂时无法检查更新，请联网后重试')
  }
}
export function activateUpdate() {
  if (busy.value || modal.value || confirmBox.value) return
  if (!registration?.waiting) {
    location.reload()
    return
  }
  applying = true
  registration.waiting.postMessage('activate')
}
