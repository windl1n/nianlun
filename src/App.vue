<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { App as MobileApp } from '@capacitor/app'
import { startSync, syncNotice } from './ui/sync/controller'
import { Icon } from './ui/icons'
import {
  initialize,
  ready,
  view,
  fatal,
  modal,
  confirmBox,
  busy,
  toast,
  switchDemo,
  snapshot,
  theme,
  demo,
  native,
  navigate,
  close,
  quick,
  refresh,
} from './ui/store'
import RecordsPage from './ui/records/RecordsPage.vue'
import ActivitiesPage from './ui/activities/ActivitiesPage.vue'
import StatsPage from './ui/stats/StatsPage.vue'
import SettingsPage from './ui/settings/SettingsPage.vue'
import SyncStatus from './ui/sync/SyncStatus.vue'
import SaveError from './ui/components/SaveError.vue'
import Sheet from './ui/components/Sheet.vue'
import EntryDialog from './ui/records/EntryDialog.vue'
import ActivityDialog from './ui/activities/ActivityDialog.vue'
import PinDialog from './ui/activities/PinDialog.vue'
import CategoryDialog from './ui/activities/CategoryDialog.vue'
import ImportDialog from './ui/settings/ImportDialog.vue'
import CredentialDialog from './ui/sync/CredentialDialog.vue'
import MonthlyEntryDialog from './ui/activities/MonthlyEntryDialog.vue'
import ActivityDetails from './ui/activities/ActivityDetails.vue'
import ActivityPicker from './ui/records/ActivityPicker.vue'
import FilterDialog from './ui/stats/FilterDialog.vue'
const nav = [
  ['home', 'notebook-text', '记录'],
  ['activities', 'layers', '活动'],
  ['ring', 'target', '年轮'],
  ['settings', 'settings', '设置'],
] as const
const sim = ref(false),
  scrolling = ref(false)
const slowStart = ref(false)
watch(
  theme,
  (key) => {
    const root = document.getElementById('treediary')!
    root.dataset.theme = key
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', getComputedStyle(root).getPropertyValue('--sky').trim())
  },
  { immediate: true },
)
let timer: ReturnType<typeof setTimeout>
function onScroll() {
  if (view.page !== 'home' || modal.value || document.getElementById('treediary')!.clientWidth > 640)
    return
  scrolling.value = true
  clearTimeout(timer)
  timer = setTimeout(() => {
    scrolling.value = false
  }, 260)
}
function simulate() {
  sim.value = !sim.value
  document.getElementById('treediary')!.toggleAttribute('data-sim', sim.value)
  document.querySelector('.nl-app')?.scrollTo(0, 0)
}
function reload() {
  location.reload()
}
// Only register a close warning during a real local commit. The browser
// decides whether it can show a prompt. Do not delay ordinary navigation.
if (!native) {
  const warn = (event: BeforeUnloadEvent) => {
    event.preventDefault()
    event.returnValue = true
  }
  watch(
    () => busy.value && !demo.value,
    (pending) => {
      if (pending) window.addEventListener('beforeunload', warn)
      else window.removeEventListener('beforeunload', warn)
    },
    { flush: 'sync' },
  )
}
onMounted(async () => {
  // A blocked browser database or a lost WebView callback must not strand
  // the user. Keep the original read alive and never replace a slow database.
  const waiting = setTimeout(() => (slowStart.value = true), 12000)
  await initialize()
  clearTimeout(waiting)
  if (ready.value) startSync()
  document.addEventListener('scroll', onScroll, { passive: true, capture: true })
  if (native) {
    await MobileApp.addListener('backButton', () => {
      const dialog = Array.from(document.querySelectorAll('dialog[open]')).at(-1)
      const status = document.querySelector<HTMLDetailsElement>('.nl-status[open]')
      if (dialog) dialog.dispatchEvent(new Event('cancel', { cancelable: true }))
      else if (status) status.open = false
      else if (view.page !== 'home') navigate('home')
      else void MobileApp.minimizeApp()
    })
    await MobileApp.addListener('appStateChange', ({ isActive }) => {
      if (isActive) void refresh()
    })
  }
})
</script>
<template>
  <div v-if="fatal" class="nl-start" role="alert">
    <p>{{ fatal }}</p>
    <button class="nl-secondary" @click="reload">重新打开</button>
  </div>
  <div v-else-if="!ready" class="nl-start" role="status">
    <p>正在打开本地手记…</p>
    <template v-if="slowStart">
      <p>读取时间较长。可以继续等待或重新打开，请勿清除数据。</p>
      <button class="nl-secondary" @click="reload">重新打开</button>
    </template>
  </div>
  <div v-else class="nl-app" :data-page="view.page" :class="{ 'nl-scrolling': scrolling }">
    <header class="nl-top">
      <div class="nl-bar">
        <button class="nl-logo" data-act="page:home" aria-label="年轮首页" @click="navigate('home')">
          <span class="nl-mark"
            ><b
              ><b
                ><b><b /></b></b></b></span
          ><strong>年轮</strong>
        </button>
        <nav aria-label="主要页面">
          <button
            v-for="[key, icon, label] in nav"
            :key="key"
            :data-act="'page:' + key"
            :class="{ sel: key === view.page }"
            :aria-current="view.page === key ? 'page' : undefined"
            :title="key === 'settings' ? syncNotice : undefined"
            :aria-description="key === 'settings' ? syncNotice : undefined"
            @click="navigate(key)"
          >
            <Icon :name="icon" /><span>{{ label }}</span>
          </button>
        </nav>
        <div class="nl-note" :class="{ up: toast }" role="status" aria-live="polite">
          <template v-if="toast">
            <Icon name="circle-check" />
            <span :title="toast.message">{{ toast.message }}</span>
            <button v-if="toast.undo" data-act="undo" @click="toast.undo">撤销</button>
          </template>
        </div>
        <div class="nl-top-actions">
          <button
            v-if="!sim && !native"
            class="nl-sim"
            data-act="sim"
            aria-label="手机预览"
            @click="simulate"
          >
            <Icon name="smartphone" /><span>手机预览</span>
          </button>
          <SyncStatus v-if="!demo" />
          <button class="nl-pri nl-head-add" data-act="quick" @click="quick()">
            <Icon name="plus" />记一笔
          </button>
          <button
            class="nl-cog"
            data-act="page:settings"
            aria-label="设置"
            :title="syncNotice"
            :aria-description="syncNotice"
            @click="navigate('settings')"
          >
            <Icon name="settings" />
          </button>
        </div>
      </div>
      <button
        v-if="view.page === 'home'"
        class="nl-fab"
        data-act="quick"
        aria-label="记一笔"
        @click="quick()"
      >
        <Icon name="plus" />
      </button>
      <button v-if="sim" class="nl-sim-back" data-act="sim" @click="simulate">
        <Icon name="monitor" />返回桌面布局
      </button>
    </header>
    <aside v-if="demo" class="nl-demo">
      <span>示例手记 · 仅供试记</span
      ><button class="nl-link" @click="switchDemo(false)">
        返回我的手记<Icon name="arrow-right" />
      </button>
    </aside>
    <main class="nl-main">
      <SaveError v-if="!modal && !confirmBox" />
      <RecordsPage v-if="view.page === 'home'" />
      <ActivitiesPage v-else-if="view.page === 'activities'" />
      <StatsPage v-else-if="view.page === 'ring'" />
      <SettingsPage v-else />
    </main>
    <template v-if="modal">
      <ActivityPicker v-if="modal.type === 'pick'" :date="modal.date" :cat="modal.cat" />
      <EntryDialog v-else-if="modal.type === 'entry'" :a="modal.a" :date="modal.date" :old="modal.old" />
      <ActivityDialog
        v-else-if="modal.type === 'activity'"
        :a="modal.a"
        :cat="modal.cat"
        :then="modal.then"
        :date="modal.date"
      />
      <PinDialog v-else-if="modal.type === 'pins'" />
      <CategoryDialog v-else-if="modal.type === 'category'" :cat="modal.cat" />
      <CredentialDialog v-else-if="modal.type === 'credentials'" :file="modal.file" />
      <ImportDialog v-else-if="modal.type === 'import'" :preview="modal.preview" />
      <FilterDialog
        v-else-if="modal.type === 'filter'"
        :mode="modal.mode"
        :id="modal.id"
        :key="modal.mode"
      />
      <FilterDialog v-else-if="modal.type === 'combo'" mode="menu" :id="modal.id" key="menu" />
      <ActivityDetails
        v-else-if="modal.type === 'detail' || modal.type === 'fix'"
        :key="modal.type + snapshot!.head.revision"
        :id="modal.a"
        :fix="modal.type === 'fix'"
      />
      <MonthlyEntryDialog
        v-else-if="modal.type === 'history'"
        :key="modal.old?.id"
        :id="modal.a"
        :old="modal.old"
      />
    </template>
    <Sheet
      v-if="confirmBox"
      confirmation
      class="ask"
      :title="confirmBox.title"
      @submit="confirmBox.task"
    >
      <p class="nl-confirm-copy">{{ confirmBox.message }}</p>
      <div class="nl-formrow">
        <button class="nl-secondary" type="button" @click="close">取消</button
        ><button class="nl-pri" type="submit" :disabled="busy">{{ confirmBox.button }}</button>
      </div>
    </Sheet>
  </div>
</template>
