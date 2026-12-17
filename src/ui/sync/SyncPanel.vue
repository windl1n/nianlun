<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { formatSyncTime } from './conflicts'
import ConflictReview from './ConflictReview.vue'
import WebDAVSetup from './WebDAVSetup.vue'
import { MAX_CREDENTIAL_BYTES } from '../../storage/credentialBackup'
import { androidDAV } from '../../sync/android'
import S3Setup from './S3Setup.vue'
import { download } from '../files'
import { ask, close, inform, open, journal, native, snapshot, busy } from '../store'
import {
  syncState,
  setup,
  active,
  activeName,
  enabled,
  firstService,
  isS3,
  hasSavedCredentials,
  canResume,
  manualSync,
  setManualSync,
  providerName,
  selectProvider,
  review,
  dirty,
  inFlight,
  connect,
  cancelLogin,
  confirmAccount,
  syncNow,
  disconnect,
} from './controller'
import { Icon } from '../icons'

const credentialsInput = ref<HTMLInputElement>()
function importFile() {
  const input = credentialsInput.value!
  const file = input.files?.[0]
  input.value = ''
  if (!file || !canManage.value || inFlight.value || busy.value) return
  if (file.size > MAX_CREDENTIAL_BYTES) return inform('文件过大，请选择年轮凭据备份')
  open({ type: 'credentials', file })
}
const needsLocalNetwork = ref(false)
onMounted(async () => {
  if (!native) return
  const status = await androidDAV.networkStatus().catch(() => null)
  needsLocalNetwork.value = !!status?.required && !status.granted
})
async function requestLocalNetwork() {
  const result = await androidDAV.requestPermissions().catch(() => null)
  needsLocalNetwork.value = result?.lan !== 'granted'
  inform(
    needsLocalNetwork.value ? '未获得局域网权限，可在系统设置中允许访问附近的设备' : '已允许访问局域网',
  )
}
const editing = ref(false)
function toggleEditing() {
  cancelLogin()
  editing.value = !editing.value
}
const secure = !!globalThis.crypto?.subtle
const stage = computed(() =>
  setup.stage !== 'idle' ? setup.stage : enabled.value ? syncState.stage : 'idle',
)
const canManage = computed(
  () => secure && !review.value && setup.stage !== 'confirm' && setup.stage !== 'linking',
)
const showForm = computed(
  () =>
    canManage.value &&
    (editing.value || (!hasSavedCredentials.value && (!enabled.value || !syncState.authorized))),
)
const message = computed(
  () =>
    setup.message ||
    (enabled.value && setup.stage === 'idle' && !(dirty.value && syncState.stage === 'done')
      ? syncState.message
      : ''),
)
watch([isS3, hasSavedCredentials], () => (editing.value = false))
watch(
  () => setup.stage,
  (next) => {
    if (next === 'confirm') editing.value = false
    if (next === 'confirm' || next === 'error') {
      document
        .querySelector<HTMLElement>(next === 'confirm' ? '.nl-cloud-confirm' : '.nl-sync-msg')
        ?.scrollIntoView({ block: 'nearest' })
    }
  },
  { flush: 'post' },
)
const lastSync = computed(() => snapshot.value?.head.lastSync)
const status = computed(() => {
  switch (stage.value) {
    case 'testing':
    case 'probing':
      return '正在检查 ' + providerName.value + ' 连接…'
    case 'restoring':
      return '正在恢复连接…'
    case 'confirm':
      return '连接成功，请核对存储位置'
    case 'linking':
      return setup.saveOnly ? '正在保存凭据…' : '正在启用…'
    case 'running':
      return '正在同步…'
    case 'review':
      return '有 ' + review.value?.plan.conflicts.length + ' 项修改需要确认'
  }
  if (!enabled.value) return hasSavedCredentials.value ? providerName.value + ' 未开启' : '未开启'
  if (canResume.value && manualSync.value && syncState.stage === 'idle')
    return dirty.value ? '有本地修改待同步' : '已关联'
  if (!syncState.authorized) return '需要重新连接'
  if (syncState.stage === 'error') return '同步未完成'
  return dirty.value ? '有本地修改待同步' : '已关联'
})
function disconnectAsk() {
  ask(
    '断开 ' + providerName.value + '？',
    (hasSavedCredentials.value ? '已保存的凭据会保留，下次可手动连接。' : '') +
      '将停止本机同步，保留本机手记、云端文件和绑定信息。已提交的上传可能仍会完成。',
    '断开关联',
    () => {
      close()
      void disconnect()
    },
  )
}
function forgetAsk() {
  ask(
    '删除这台设备上的 ' + providerName.value + ' 凭据？',
    (enabled.value ? '将停止 ' + providerName.value + ' 同步。' : '') +
      '将删除本机保存的凭据。手记、已确认的位置绑定和云端文件会保留。' +
      (!enabled.value && activeName.value ? activeName.value + ' 仍会保持启用。' : ''),
    '删除凭据',
    () => {
      close()
      void disconnect(true)
    },
  )
}
</script>
<template>
  <section
    id="nl-sync"
    tabindex="-1"
    class="nl-block nl-set nl-sync"
    aria-label="云端同步"
    :data-stage="stage"
    :data-provider="setup.provider"
    :data-active="active"
  >
    <div class="nl-cloud-head">
      <h2>云端同步</h2>
      <div class="nl-seg" role="group" aria-label="同步服务">
        <button
          :class="{ on: isS3 }"
          :aria-pressed="isS3"
          data-act="sync:s3"
          :disabled="!canManage || busy || inFlight"
          @click="selectProvider('s3')"
        >
          S3 <span v-if="active === 's3'">已启用</span
          ><span v-else-if="snapshot?.head.savedS3">已保存</span>
        </button>
        <button
          :class="{ on: !isS3 }"
          :aria-pressed="!isS3"
          data-act="sync:webdav"
          :disabled="!canManage || busy || inFlight"
          @click="selectProvider('webdav')"
        >
          WebDAV <span v-if="active === 'webdav'">已启用</span
          ><span v-else-if="snapshot?.head.savedWebDAV">已保存</span>
        </button>
      </div>
    </div>
    <div class="nl-setting">
      <div>
        <b>本机同步方式{{ activeName ? ' · ' + activeName : '' }}</b>
        <small v-if="manualSync">只在你确认连接或点击同步时合并，重开和联网时不自动同步。</small>
        <small v-else>连接后在前台自动同步。修改约 3.5 秒后同步，空闲时约每 90 秒检查一次。</small>
      </div>
      <div class="nl-seg" role="group" aria-label="本机同步方式">
        <button
          :class="{ on: !manualSync }"
          :aria-pressed="!manualSync"
          data-act="sync:auto"
          :disabled="busy || inFlight || !!review"
          @click="setManualSync(false)"
        >
          自动同步
        </button>
        <button
          :class="{ on: manualSync }"
          :aria-pressed="manualSync"
          data-act="sync:manual"
          :disabled="busy || inFlight || !!review"
          @click="setManualSync(true)"
        >
          仅手动同步
        </button>
      </div>
    </div>
    <div class="nl-setting">
      <div>
        <b class="nl-cloud-title" role="status"
          ><Icon
            :name="
              enabled && syncState.authorized && !dirty && stage === 'done' ? 'cloud-check' : 'cloud'
            "
          />{{ status }}</b
        >
        <small v-if="setup.account && setup.stage === 'idle'">{{ setup.account }}</small>
        <small v-else-if="enabled && syncState.account && setup.stage === 'idle'">{{
          syncState.account
        }}</small>
        <small v-if="enabled && lastSync">上次同步 {{ formatSyncTime(lastSync) }}</small>
        <small v-if="enabled && dirty && !syncState.authorized && !inFlight && !canResume"
          >本机有修改尚未同步。</small
        >
        <small v-if="!secure" role="alert"
          >当前页面缺少安全的加密环境。请通过 HTTPS 或本机 localhost 打开年轮后再连接。</small
        >
        <template v-else-if="canManage">
          <small v-if="!enabled && hasSavedCredentials">
            凭据已加密保存在本机。{{
              activeName ? '当前使用 ' + activeName + ' 同步。' : '启用前会再次核对位置。'
            }}
          </small>
          <small v-else-if="!enabled">
            {{
              activeName
                ? '保存凭据后仍使用 ' + activeName + ' 同步。'
                : firstService
                  ? '首个服务确认后默认启用。'
                  : '保存后可手动启用。'
            }}
            测试只检查目录，不读写手记。
          </small>
          <small v-else-if="hasSavedCredentials && !canResume && syncState.authorized"
            >本次凭据仅临时使用，测试和导出使用本机原先保存的凭据。</small
          >
          <small v-else-if="hasSavedCredentials">
            凭据已加密保存在本机。{{
              canResume
                ? manualSync
                  ? '点「立即同步」使用。'
                  : '重新打开时自动连接。'
                : '启用前会再次核对位置。'
            }}
          </small>
        </template>
      </div>
      <button
        v-if="
          canManage &&
          !editing &&
          hasSavedCredentials &&
          (!enabled || (!canResume && !syncState.authorized))
        "
        class="nl-pri"
        :disabled="busy || inFlight"
        data-act="sync:restore"
        @click="connect('enable')"
      >
        {{ enabled ? '重新连接' : '启用同步' }}
      </button>
      <button
        v-else-if="
          enabled &&
          (syncState.authorized || canResume) &&
          !review &&
          !editing &&
          setup.stage !== 'confirm'
        "
        class="nl-secondary"
        :disabled="busy || inFlight"
        data-act="sync:now"
        @click="syncNow()"
      >
        <Icon name="refresh-cw" />立即同步
      </button>
    </div>
    <details v-if="needsLocalNetwork" class="nl-lan">
      <summary>使用局域网内的 NAS</summary>
      <p>Android 17 及以上版本访问局域网服务器需要附近设备权限。公网服务无需开启。</p>
      <button type="button" class="nl-link" data-act="sync:lan" @click="requestLocalNetwork">
        允许访问局域网
      </button>
    </details>
    <div
      v-if="canManage"
      class="nl-credential-tools"
      :class="{ saved: hasSavedCredentials && !editing }"
    >
      <button
        v-if="hasSavedCredentials && !showForm"
        type="button"
        class="nl-link"
        :disabled="busy || inFlight"
        data-act="sync:test"
        @click="connect('test')"
      >
        <Icon name="link" />测试连接
      </button>
      <button
        v-if="hasSavedCredentials"
        type="button"
        class="nl-link"
        :disabled="busy || inFlight"
        data-act="sync:edit"
        @click="toggleEditing"
      >
        <Icon name="pencil" />{{ editing ? '取消更换' : '更换凭据' }}
      </button>
      <button
        v-if="hasSavedCredentials"
        type="button"
        class="nl-link"
        :disabled="busy || inFlight"
        data-act="credentials:export"
        @click="open({ type: 'credentials' })"
      >
        <Icon name="download" />导出凭据
      </button>
      <button
        type="button"
        class="nl-link"
        data-act="credentials:import"
        :disabled="busy || inFlight"
        @click="credentialsInput?.click()"
      >
        <Icon name="upload" />导入凭据
      </button>
      <input
        id="credentials-upload"
        hidden
        type="file"
        accept=".json,application/json"
        ref="credentialsInput"
        @change="importFile"
      />
    </div>
    <component :is="isS3 ? S3Setup : WebDAVSetup" v-if="showForm" />
    <p
      v-if="message"
      class="nl-sync-msg"
      :class="{ warn: setup.message ? setup.stage === 'error' : stage === 'error' }"
      aria-live="polite"
    >
      {{ message }}
    </p>
    <div v-if="setup.stage === 'confirm'" class="nl-cloud-confirm">
      <p class="nl-cloud-account">
        <b>{{ setup.account }}</b>
      </p>
      <p v-if="setup.saveOnly">
        仅在本机加密{{ hasSavedCredentials ? '替换' : '保存' }} {{ providerName }} 凭据。
        {{ activeName ? activeName + ' 继续同步。' : '' }}需要时再点「启用同步」。
        {{ setup.creatingFolder ? '专用目录将在启用时创建。' : '' }}
      </p>
      <template v-else>
        <p v-if="!enabled && activeName">
          确认后将停止 {{ activeName }} 同步并启用 {{ providerName }}。原来保存的凭据和云端文件会保留。
        </p>
        <p>
          将本机的 {{ journal.activities.length }} 项活动、{{ journal.entries.length }}
          笔记录及偏好与此存储位置双向合并。相同记录的删除也会同步，冲突时由你选择。
        </p>
        <p v-if="setup.creatingFolder">确认后将在上述位置创建专用目录。</p>
        <p>云端文件包含明文备注，请确认这是你的私有目录。关联后会绑定此位置。</p>
        <p v-if="!enabled && (isS3 ? snapshot?.head.webdavOwner : snapshot?.head.s3Owner)">
          之前从其他服务合并的记录也会同步到新位置。
        </p>
        <p v-if="setup.savingCredentials">
          确认后将在此设备加密{{ hasSavedCredentials ? '替换' : '保存' }}凭据。{{
            manualSync ? '下次同步无需重填。' : '重新打开时自动连接。'
          }}
        </p>
        <p v-if="snapshot?.rows.size">
          <button
            type="button"
            class="nl-link"
            data-act="sync:backup"
            :disabled="busy"
            @click="download"
          >
            <Icon name="download" />先导出本机备份
          </button>
        </p>
      </template>
      <div class="nl-formrow">
        <button class="nl-secondary" data-act="sync:cancel" @click="cancelLogin">取消</button>
        <button
          class="nl-pri"
          data-act="sync:confirm"
          :disabled="busy || inFlight"
          @click="confirmAccount"
        >
          {{ setup.saveOnly ? '保存凭据' : '确认并同步' }}
        </button>
      </div>
    </div>
    <button v-if="setup.stage === 'testing'" class="nl-link" data-act="sync:cancel" @click="cancelLogin">
      取消检查
    </button>
    <ConflictReview v-if="review" :plan="review.plan" />
    <div class="nl-cloud-foot">
      <details>
        <summary>同步与隐私</summary>
        <p>
          凭据可在本机加密保存，不随手记备份或同步。可按服务单独用口令加密导出或导入。
          {{
            native
              ? '卸载或清除应用数据会丢失本机保存的凭据。'
              : '同一网站的脚本可使用已保存的凭据。公共设备请取消保存，清除站点数据会丢失本机凭据。'
          }}
        </p>
        <p>
          每台设备只写自己的文件。云端包含明文备注，未做端到端加密。请保留本地备份。示例手记不参与同步。
        </p>
        <p>每种服务各保存一套凭据。同一时间只启用一项，切换时保留原绑定和两端记录。</p>
      </details>
      <button
        v-if="hasSavedCredentials && canManage"
        class="nl-link"
        data-act="sync:delete"
        :disabled="busy || inFlight"
        @click="forgetAsk"
      >
        删除凭据
      </button>
      <button
        v-if="enabled && setup.stage !== 'confirm'"
        class="nl-link"
        data-act="sync:disconnect"
        :disabled="busy || (setup.stage !== 'idle' && setup.stage !== 'error')"
        @click="disconnectAsk"
      >
        <Icon name="unlink" />断开关联
      </button>
    </div>
  </section>
</template>
