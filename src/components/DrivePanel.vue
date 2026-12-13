<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { type Body, type Key, type Version, statFields, type StatKey } from '../domain/model'
import { fmt, statusText } from '../domain/journal'
import { configured } from '../sync/auth'
import { ask, close, journal, native, snapshot, busy } from '../ui/store'
import {
  drive,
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
const picked = ref<Record<string, number>>({})
watch(review, () => (picked.value = {}))
const allSelected = computed(() =>
  review.value?.plan.conflicts.every((c) => picked.value[c.key] !== undefined),
)
const lastSync = computed(() => snapshot.value?.head.lastSync)
const status = computed(() => {
  switch (drive.stage) {
    case 'preparing':
      return '正在加载授权组件…'
    case 'authorizing':
      return '正在等待 Google 授权…'
    case 'confirm':
      return '请核对同步账号'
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
  if (!drive.authorized) return '需要重新授权'
  return dirty.value ? '有本地修改待同步' : '已关联'
})
const time = (stamp: number) => (stamp ? new Date(stamp).toLocaleString('zh-CN') : '原型导入')
function disconnectAsk() {
  ask(
    '断开 Google Drive？',
    '将停止本机的同步。本机记录、Drive 文件和当前手记的账号归属会保留。已提交的上传可能仍会完成。',
    '断开关联',
    () => {
      close()
      void disconnect()
    },
  )
}
function describe(item: Body | null) {
  if (!item) return '已删除'
  const db = journal.value
  switch (item.kind) {
    case 'entry':
      return [
        db.acts.get(item.a)?.name,
        item.date,
        fmt(item.min),
        item.eff !== 1 ? '有效度 ' + item.eff : '',
        item.pos === null ? '' : '进度 ' + item.pos,
        item.note,
      ]
        .filter(Boolean)
        .join(' · ')
    case 'correction':
      return [db.acts.get(item.a)?.name, item.date, '进度 ' + item.pos].filter(Boolean).join(' · ')
    case 'activity':
      return [
        item.name,
        db.cats.get(item.cat)?.name,
        statusText[item.status],
        '第 ' + item.rounds.length + ' 遍',
        item.unit ? '总量 ' + (item.total ?? '未设') + item.unit : '',
        item.step ? item.step + ' 分钟' : '跟随全局',
        item.eff ? '启用有效度' : '关闭有效度',
        item.pin ? '置顶' : '不置顶',
      ]
        .filter(Boolean)
        .join(' · ')
    case 'category':
      return [item.name, item.icon, item.color].join(' · ')
    case 'combo':
      return [
        item.name,
        ...item.cats.map((c) => db.cats.get(c)?.name || '新增分类'),
        ...item.ids.map((id) => db.acts.get(id)?.name || '新增活动'),
      ].join(' · ')
    case 'preferences':
      return [
        item.step + ' 分钟',
        item.groups ? '按分类' : '按活动',
        ...Object.keys(statFields).map((key) => {
          const k = key as StatKey
          return statFields[k][2].find((o) => o[0] === item.stats[k])?.[1]
        }),
      ].join(' · ')
  }
}
function kind(row: Version) {
  return labels[row.key.split('/')[0] as Body['kind']]
}
function decide() {
  if (!allSelected.value) return
  void resolveConflicts(new Map(Object.entries(picked.value) as [Key, number][]))
}
</script>
<template>
  <section class="nl-block nl-set nl-drive" aria-label="Google Drive 同步" :data-stage="drive.stage">
    <h2>Google Drive 同步</h2>
    <div class="nl-setting">
      <div>
        <b class="nl-cloud-title" role="status"
          ><Icon :name="drive.authorized && !dirty ? 'cloud-check' : 'cloud'" />{{ status }}</b
        >
        <small v-if="drive.account">{{ drive.account }}</small>
        <small v-if="linked && lastSync">上次同步 {{ time(lastSync) }}</small>
        <small v-if="!configured"
          >此网页尚未配置 Google 客户端。可先用 JSON 备份在设备间转移手记。</small
        >
        <small v-else-if="!linked">可选。只访问年轮的应用数据目录。开启后将合并手记、备注和偏好。</small>
        <small v-else>授权有效时会在前台同步。断网仍可记录。</small>
      </div>
      <button
        v-if="configured && !drive.authorized && !inFlight && drive.stage !== 'confirm'"
        class="nl-secondary"
        :disabled="busy"
        data-act="drive:authorize"
        @click="connect"
      >
        {{ !drive.sdk ? '准备授权' : linked ? '重新授权' : '选择 Google 账号' }}
      </button>
      <button
        v-if="drive.authorized && !review"
        class="nl-secondary"
        :disabled="busy || inFlight"
        data-act="drive:sync"
        @click="syncNow()"
      >
        <Icon name="refresh-cw" />立即同步
      </button>
    </div>
    <p
      v-if="drive.message"
      class="nl-drive-msg"
      :class="{ warn: drive.stage === 'error' }"
      aria-live="polite"
    >
      {{ drive.message }}
    </p>
    <div v-if="drive.stage === 'confirm'" class="nl-cloud-confirm">
      <p>
        将本机的 {{ journal.activities.length }} 项活动、{{
          journal.entries.length
        }}
        笔记录及偏好与此账号双向合并。相同记录的删除也会同步，冲突时由你选择。
      </p>
      <p>建议先导出独立备份。关联后，本机这份手记只允许与该账号同步。</p>
      <div class="nl-formrow">
        <button class="nl-secondary" data-act="drive:cancel" @click="cancelLogin">取消</button>
        <button class="nl-pri" data-act="drive:confirm" :disabled="busy" @click="confirmAccount">
          确认并同步
        </button>
      </div>
    </div>
    <button
      v-if="drive.stage === 'authorizing' || drive.stage === 'preparing'"
      class="nl-link"
      data-act="drive:cancel"
      @click="cancelLogin"
    >
      取消授权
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
      <p>只保留每项选中的版本。未确认前可以继续在本机记录。</p>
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
        <p>
          未开启时不自动访问 Google。授权使用 Google
          的账号选择器，年轮用账号标识的摘要核对归属。无需在年轮中输入密码。
        </p>
        <p>
          每个安装实例只写自己的同步文件。Drive
          内的数据包含明文备注，未做端到端加密。请同时保留本地备份。示例手记不参与同步。
        </p>
        <p>
          重新打开{{
            native ? '应用' : '网页'
          }}或授权过期后请重新授权。断开会停止本机同步，保留两端记录和本机账号归属。也可在 Google
          账号的第三方连接设置中撤销授权。
        </p>
      </details>
      <button
        v-if="linked"
        class="nl-link"
        data-act="drive:disconnect"
        :disabled="busy || drive.stage === 'disconnecting'"
        @click="disconnectAsk"
      >
        <Icon name="unlink" />断开关联
      </button>
    </div>
  </section>
</template>
