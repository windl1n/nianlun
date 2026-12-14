<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { Body, Key, Version } from '../domain/model'
import { describePlan } from '../ui/conflicts'
import GoogleSetup from './GoogleSetup.vue'
import S3Setup from './S3Setup.vue'
import { download } from '../ui/files'
import { ask, close, journal, native, snapshot, busy } from '../ui/store'
import {
  syncState,
  isS3,
  hasSavedS3,
  canResumeS3,
  manualSync,
  setManualSync,
  providerName,
  selectProvider,
  review,
  linked,
  dirty,
  inFlight,
  connect,
  cancelLogin,
  confirmAccount,
  syncNow,
  resolveConflicts,
  disconnect,
} from '../ui/cloud'
import { Icon } from '../ui/icons'

const labels = {
  category: '分类',
  activity: '活动',
  entry: '时间记录',
  correction: '进度修正',
  preferences: '偏好设置',
  combo: '统计组合',
}
const configuring = ref(false)
const editingS3 = ref(false)
watch(
  () => syncState.stage,
  (stage) => {
    if (stage === 'confirm' || stage === 'disconnecting') editingS3.value = false
  },
)
const secure = !!globalThis.crypto?.subtle
watch(isS3, () => (configuring.value = false))
watch(
  configuring,
  (open) => {
    if (open) document.querySelector('.nl-cloud-setup')?.scrollIntoView({ block: 'nearest' })
  },
  { flush: 'post' },
)
const canConnect = computed(
  () => secure && !syncState.authorized && !inFlight.value && syncState.stage !== 'confirm',
)
watch(
  () => syncState.stage,
  (stage, previous) => {
    if (
      stage === 'confirm' ||
      (stage === 'error' && ['probing', 'preparing', 'authorizing'].includes(previous))
    ) {
      document
        .querySelector<HTMLElement>(stage === 'confirm' ? '.nl-cloud-confirm' : '.nl-drive-msg')
        ?.scrollIntoView({ block: 'nearest' })
    }
  },
  { flush: 'post' },
)
const picked = ref<Record<string, number>>({})
watch(review, () => (picked.value = {}))
const allSelected = computed(() =>
  review.value?.plan.conflicts.every((c) => picked.value[c.key] !== undefined),
)
const lastSync = computed(() => snapshot.value?.head.lastSync)
const status = computed(() => {
  switch (syncState.stage) {
    case 'probing':
      return '正在检查 S3 连接…'
    case 'restoring':
      return '正在恢复连接…'
    case 'preparing':
      return '正在加载授权组件…'
    case 'authorizing':
      return '正在等待 Google 授权…'
    case 'confirm':
      return isS3.value ? '连接成功，请核对存储位置' : '请核对同步账号'
    case 'linking':
      return '正在关联…'
    case 'running':
      return '正在同步…'
    case 'disconnecting':
      return '正在断开…'
    case 'review':
      return '有 ' + review.value?.plan.conflicts.length + ' 项修改需要确认'
  }
  if (!linked.value) return '未开启'
  if (canResumeS3.value && manualSync.value && syncState.stage === 'idle')
    return dirty.value ? '有本地修改待同步' : '已关联'
  if (!syncState.authorized) return isS3.value ? '需要重新连接' : '需要重新授权'
  if (syncState.stage === 'error') return '同步未完成'
  return dirty.value ? '有本地修改待同步' : '已关联'
})
const time = (stamp: number) => (stamp ? new Date(stamp).toLocaleString('zh-CN') : '原型导入')
function disconnectAsk() {
  ask(
    '断开 ' + providerName.value + '？',
    (isS3.value && hasSavedS3.value ? '已保存的凭据会保留，下次可手动连接。' : '') +
      '将停止本机同步，保留本机手记、云端文件和绑定信息。已提交的上传可能仍会完成。',
    '断开关联',
    () => {
      close()
      void disconnect()
    },
  )
}
function forgetS3Ask() {
  ask(
    '删除这台设备上的 S3 凭据？',
    '将停止 S3 同步并删除已保存的密钥和临时令牌。手记、存储地址和云端文件会保留，下次连接需重新输入凭据。',
    '删除凭据',
    () => {
      close()
      void disconnect(true)
    },
  )
}
const describe = computed(() => (review.value ? describePlan(review.value.plan) : () => ''))
const activityConflict = computed(() =>
  review.value?.plan.conflicts.some((c) => c.key.startsWith('activity/')),
)
function kind(row: Version) {
  return labels[row.key.split('/')[0] as Body['kind']]
}
function decide() {
  if (!allSelected.value) return
  void resolveConflicts(new Map(Object.entries(picked.value) as [Key, number][]))
}
</script>
<template>
  <section
    id="nl-sync"
    tabindex="-1"
    class="nl-block nl-set nl-drive"
    aria-label="云端同步"
    :data-stage="syncState.stage"
    :data-provider="syncState.provider"
  >
    <div class="nl-cloud-head">
      <h2>{{ linked ? providerName + ' 同步' : '云端同步' }}</h2>
      <div v-if="!linked" class="nl-seg" role="group" aria-label="同步服务">
        <button
          :class="{ on: !isS3 }"
          :aria-pressed="!isS3"
          data-act="sync:drive"
          :disabled="!canConnect"
          @click="selectProvider('drive')"
        >
          Google Drive
        </button>
        <button
          :class="{ on: isS3 }"
          :aria-pressed="isS3"
          data-act="sync:s3"
          :disabled="!canConnect"
          @click="selectProvider('s3')"
        >
          S3
        </button>
      </div>
    </div>
    <div class="nl-setting">
      <div>
        <b>本机同步方式</b>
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
              syncState.authorized && !dirty && syncState.stage === 'done' ? 'cloud-check' : 'cloud'
            "
          />{{ status }}</b
        >
        <small v-if="syncState.account && syncState.stage !== 'confirm'">{{ syncState.account }}</small>
        <small v-if="linked && lastSync">上次同步 {{ time(lastSync) }}</small>
        <small v-if="dirty && !syncState.authorized && !inFlight && !canResumeS3"
          >本机有修改尚未同步。</small
        >
        <small v-if="!secure" role="alert"
          >当前页面缺少安全的加密环境。请通过 HTTPS 或本机 localhost 打开年轮后再连接。</small
        >
        <small v-else-if="isS3 && !linked && syncState.stage !== 'confirm'"
          >使用私有存储桶。测试只列出目录，确认后才读写手记。</small
        >
        <small v-else-if="!isS3 && !syncState.authorized">{{
          linked ? '核对原账号后继续同步。' : '只访问年轮的应用数据目录。确认后才会双向合并。'
        }}</small>
        <small v-if="isS3 && hasSavedS3 && syncState.stage !== 'confirm'">
          凭据已加密保存在本机。{{
            canResumeS3
              ? manualSync
                ? '点「立即同步」使用。'
                : '重新打开时自动连接。'
              : '可手动恢复连接。'
          }}
        </small>
      </div>
      <button
        v-if="!isS3 && canConnect && !configuring"
        class="nl-pri"
        :disabled="busy"
        data-act="drive:authorize"
        @click="connect()"
      >
        {{ linked ? (manualSync ? '授权并同步' : '重新授权') : '连接 Google Drive' }}
      </button>
      <button
        v-if="isS3 && hasSavedS3 && canConnect && !editingS3"
        class="nl-pri"
        :disabled="busy"
        :data-act="canResumeS3 ? 'drive:sync' : 's3:restore'"
        @click="connect(undefined, 'saved')"
      >
        {{ canResumeS3 ? '立即同步' : '使用已保存的凭据' }}
      </button>
      <button
        v-if="syncState.authorized && !review"
        class="nl-secondary"
        :disabled="busy || inFlight"
        data-act="drive:sync"
        @click="syncNow()"
      >
        <Icon name="refresh-cw" />立即同步
      </button>
    </div>
    <GoogleSetup v-if="!native && !isS3 && configuring && canConnect" @close="configuring = false" />
    <button
      v-if="isS3 && hasSavedS3 && canConnect && syncState.stage !== 'error'"
      class="nl-link"
      data-act="s3:edit"
      @click="editingS3 = !editingS3"
    >
      {{ editingS3 ? '取消更换' : '更换凭据' }}
    </button>
    <S3Setup
      v-if="
        isS3 &&
        (canConnect || syncState.stage === 'probing') &&
        (!hasSavedS3 || editingS3 || syncState.stage === 'error' || syncState.stage === 'probing')
      "
    />
    <p
      v-if="syncState.message && !(dirty && syncState.stage === 'done')"
      class="nl-drive-msg"
      :class="{ warn: syncState.stage === 'error' }"
      aria-live="polite"
    >
      {{ syncState.message }}
    </p>
    <div v-if="syncState.stage === 'confirm'" class="nl-cloud-confirm">
      <p class="nl-cloud-account">
        <b>{{ syncState.account }}</b>
      </p>
      <p>
        将本机的 {{ journal.activities.length }} 项活动、{{ journal.entries.length }} 笔记录及偏好与{{
          isS3 ? '此存储位置' : '此账号'
        }}双向合并。相同记录的删除也会同步，冲突时由你选择。
      </p>
      <p>
        {{
          isS3
            ? '云端文件包含明文备注，请确认这是你的私有目录。关联后会绑定此位置。'
            : '关联后请始终使用此 Google 账号。'
        }}
      </p>
      <p v-if="!linked && (isS3 ? snapshot?.head.owner : snapshot?.head.s3Owner)">
        这份手记曾连接其他服务，之前合并的记录也会同步到新位置。
      </p>
      <p v-if="isS3 && syncState.savingS3">
        确认后将在此设备加密{{ hasSavedS3 ? '替换' : '保存' }}凭据。{{
          manualSync ? '下次同步无需重填。' : '重新打开时自动连接。'
        }}
      </p>
      <p v-if="snapshot?.rows.size">
        <button type="button" class="nl-link" data-act="sync:backup" :disabled="busy" @click="download">
          <Icon name="download" />先导出本机备份
        </button>
      </p>
      <div class="nl-formrow">
        <button class="nl-secondary" data-act="drive:cancel" @click="cancelLogin">取消</button>
        <button class="nl-pri" data-act="drive:confirm" :disabled="busy" @click="confirmAccount">
          确认并同步
        </button>
      </div>
    </div>
    <button
      v-if="
        syncState.stage === 'authorizing' ||
        syncState.stage === 'preparing' ||
        syncState.stage === 'restoring'
      "
      class="nl-link"
      data-act="drive:cancel"
      @click="cancelLogin"
    >
      {{ syncState.stage === 'restoring' ? '取消连接' : '取消授权' }}
    </button>
    <form v-if="review" class="nl-cloud-review" @submit.prevent="decide">
      <fieldset v-for="(c, i) in review.plan.conflicts" :key="c.key">
        <legend>{{ i + 1 }} · {{ kind(c.options[0].row) }}</legend>
        <label
          v-for="(option, index) in c.options"
          :key="index"
          :class="{ chosen: picked[c.key] === index }"
        >
          <input
            v-model="picked[c.key]"
            type="radio"
            :name="'choice-' + i"
            :value="index"
            :disabled="inFlight"
          />
          <span
            ><b>{{ option.local ? '本机' : '云端' }} · {{ time(option.row.changedAt) }}</b
            ><span>{{ describe(option.row.value) }}</span></span
          >
        </label>
      </fieldset>
      <p v-if="activityConflict">
        本遍时长和进度仅统计无冲突的记录。若两端各自重开，所选版本作为当前一遍，其他遍仍保留。
      </p>
      <p>每项采用你选中的版本。未确认前可以继续在本机记录。</p>
      <button
        class="nl-pri nl-full"
        data-act="drive:resolve"
        type="submit"
        :disabled="busy || inFlight || !allSelected"
      >
        保留所选版本并同步
      </button>
    </form>
    <div class="nl-cloud-foot">
      <details>
        <summary>同步与隐私</summary>
        <p v-if="isS3">
          凭据可在本机加密保存，不随手记备份或同步。断开只停止同步，删除凭据后需重新输入。
          {{
            native
              ? '卸载或清除应用数据会丢失本机保存的凭据。'
              : '同一网站的脚本可使用已保存的凭据。公共设备请取消保存，清除站点数据会丢失本机凭据。'
          }}
        </p>
        <p v-else>
          {{
            native
              ? '自动同步时，已关联的账号会尝试通过 Google Play 服务恢复授权。'
              : '网页重开或授权到期后，需要点击授权才能继续。'
          }}年轮会先核对账号归属。
        </p>
        <p>
          每台设备只写自己的文件。云端包含明文备注，未做端到端加密。请保留本地备份。示例手记不参与同步。
        </p>
        <p>一次只能连接一项服务。断开后可切换服务，原绑定与两端记录会保留。</p>
      </details>
      <button
        v-if="isS3 && hasSavedS3 && syncState.stage !== 'confirm'"
        class="nl-link"
        data-act="s3:delete"
        :disabled="busy || inFlight"
        @click="forgetS3Ask"
      >
        删除凭据
      </button>
      <button
        v-if="!isS3 && linked && canConnect && !configuring"
        class="nl-link"
        data-act="drive:choose"
        :disabled="busy"
        @click="connect(undefined, 'choose')"
      >
        重新选账号
      </button>
      <button
        v-if="!isS3 && !native && canConnect && !configuring"
        class="nl-link"
        data-act="drive:setup"
        @click="configuring = true"
      >
        客户端设置
      </button>
      <button
        v-if="linked"
        class="nl-link"
        data-act="drive:disconnect"
        :disabled="busy || syncState.stage === 'disconnecting'"
        @click="disconnectAsk"
      >
        <Icon name="unlink" />断开关联
      </button>
    </div>
  </section>
</template>
