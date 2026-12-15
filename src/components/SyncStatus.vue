<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { version } from '../../package.json'
import { busy, native, navigate, jumpSettings, refresh, snapshot } from '../ui/store'
import {
  syncState,
  linked,
  online,
  dirty,
  review,
  inFlight,
  isS3,
  manualSync,
  canResumeS3,
  providerName,
  syncNow,
  connect,
} from '../ui/cloud'
import { googleId } from '../ui/syncSettings'
import { offline, checkUpdate, checking, upToDate, canUpdate, activateUpdate } from '../ui/offline'
import { Icon } from '../ui/icons'

const panel = ref<HTMLDetailsElement>()
const last = computed(() => snapshot.value?.head.lastSync)
const resumeDrive = computed(() => !isS3.value && !syncState.authorized && (native || !!googleId.value))
const status = computed(() => {
  if (review.value) return '有冲突'
  if (syncState.stage === 'confirm') return '待确认'
  if (syncState.stage === 'disconnecting') return '断开中'
  if (syncState.stage === 'authorizing') return '授权中'
  if (inFlight.value) return syncState.stage === 'running' ? '同步中' : '连接中'
  if (!online.value) return dirty.value ? '离线待同步' : '离线中'
  if (syncState.stage === 'error') return '同步未完成'
  if (!linked.value) return '仅本机'
  if (!syncState.authorized && !canResumeS3.value) return '待连接'
  if (dirty.value || !last.value) return '待同步'
  return syncState.stage === 'done' ? '已保持最新' : '已关联'
})
const attention = computed(() => !!review.value || ['confirm', 'error'].includes(syncState.stage))
const label = computed(() => {
  if (attention.value || inFlight.value) return status.value
  if (canUpdate.value) return '有新版本'
  if (checking.value) return '检查更新中'
  if (!linked.value && online.value && upToDate.value) return '已是最新版'
  return status.value
})
const icon = computed(() => {
  if (inFlight.value || checking.value) return 'loader-circle'
  if (attention.value) return 'circle-alert'
  if (canUpdate.value) return 'download'
  if (!online.value) return 'cloud-off'
  if (!linked.value && upToDate.value) return 'circle-check'
  if (!linked.value) return 'hard-drive'
  return status.value === '已保持最新' ? 'cloud-check' : 'cloud'
})
function sync() {
  if (syncState.authorized) void syncNow()
  else if (resumeDrive.value) void connect()
  else if (canResumeS3.value) void connect(undefined, 'saved')
}
function close() {
  if (panel.value) panel.value.open = false
}
function outside(event: Event) {
  if (panel.value?.open && !panel.value.contains(event.target as Node)) close()
}
function escape(event: KeyboardEvent) {
  // Browser focus may return to the page when a busy action is disabled.
  if (event.key !== 'Escape' || !panel.value?.open) return
  event.preventDefault()
  close()
  panel.value.querySelector('summary')?.focus({ preventScroll: true })
}
onMounted(() => {
  document.addEventListener('pointerdown', outside)
  document.addEventListener('focusin', outside)
  document.addEventListener('keydown', escape)
})
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', outside)
  document.removeEventListener('focusin', outside)
  document.removeEventListener('keydown', escape)
})
function settings(section: 'sync' | 'update') {
  close()
  navigate('settings')
  void nextTick(() => {
    if (section === 'sync') jumpSettings('sync')
    else document.getElementById('nl-update')?.focus()
  })
}
</script>
<template>
  <details ref="panel" class="nl-status" @toggle="panel?.open && !native && refresh()">
    <summary
      data-act="status"
      :class="{ warn: attention, working: inFlight || checking }"
      :aria-label="label + '，查看同步与版本'"
      :title="label"
    >
      <Icon :name="icon" /><span>{{ label }}</span>
    </summary>
    <div class="nl-status-pop">
      <div class="nl-block-title">
        <b>{{ linked ? providerName : '手记同步' }}</b><span role="status">{{ status }}</span>
      </div>
      <p v-if="linked">
        {{ manualSync ? '仅手动同步' : '自动同步' }} ·
        {{ last ? '上次同步 ' + new Date(last).toLocaleString('zh-CN') : '尚未完成首次同步' }}
      </p>
      <p v-else-if="!attention">可连接 Google Drive 或 S3 同步手记。</p>
      <p v-if="syncState.stage === 'error'">{{ syncState.message }}</p>
      <p v-else-if="syncState.stage === 'confirm'">请在同步设置中确认账号或存储位置。</p>
      <div class="nl-block-title">
        <button class="nl-link" data-act="status:settings" @click="settings('sync')">
          {{ review ? '核对冲突' : '同步设置' }}<Icon name="chevron-right" />
        </button>
        <button
          v-if="
            linked &&
            (syncState.authorized || canResumeS3 || resumeDrive) &&
            !review &&
            syncState.stage !== 'confirm'
          "
          class="nl-secondary"
          data-act="status:sync"
          :disabled="!online || busy || inFlight"
          @click="sync"
        >
          {{ inFlight ? status + '…' : resumeDrive ? '授权并同步' : '立即同步' }}
        </button>
      </div>
      <div class="nl-block-title nl-status-version">
        <span
          >{{ native ? '安卓' : '网页' }} v{{ version
          }}{{ upToDate && !canUpdate && online ? ' · 已是最新' : '' }}</span
        >
        <button v-if="native" class="nl-link" @click="settings('update')">如何更新</button>
        <button v-else-if="canUpdate" class="nl-link" @click="activateUpdate" :disabled="busy">
          立即更新
        </button>
        <button
          v-else
          class="nl-link"
          data-act="status:check"
          @click="checkUpdate"
          :disabled="checking || !online || offline === 'pending'"
        >
          {{ checking ? '检查中…' : offline === 'failed' ? '重试缓存' : '检查更新' }}
        </button>
      </div>
    </div>
  </details>
</template>
