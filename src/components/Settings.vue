<script setup lang="ts">
import { computed, ref, onMounted } from 'vue'
import { Icon } from '../ui/icons'
import { steps, themes, statFields, readStats, type StatKey, type Stats } from '../domain/model'
import { themeLabels } from '../ui/appearance'
import {
  busy,
  demo,
  snapshot,
  switchDemo,
  journal,
  theme,
  activityTab,
  native,
  updatePrefs,
  jumpSettings,
} from '../ui/store'
import { download, chooseFile, recover } from '../ui/files'
import { version, androidVersionCode } from '../../package.json'
import {
  offline,
  canUpdate,
  activateUpdate,
  checkUpdate,
  checking,
  canInstall,
  installApp,
  verifyOffline,
} from '../ui/offline'
import SyncPanel from './SyncPanel.vue'
import { dirty, linked, manualSync, review, syncState } from '../ui/cloud'
const prefs = computed(() => journal.value.prefs)
const upload = ref<HTMLInputElement>()
onMounted(() => {
  if (offline.value === 'ready') void verifyOffline()
})
const changed = computed(() =>
  Object.entries(statFields).some(([key, [fallback]]) => prefs.value.stats[key as StatKey] !== fallback),
)
const statGroups: StatKey[][] = [
  ['weighted', 'scale', 'stackReverse', 'yearScale'],
  ['skyUnit', 'skyStyle', 'trueSpan', 'skyZoom'],
]
function stat<K extends StatKey>(key: K, raw: string) {
  const value = statFields[key][2].find(([v]) => String(v) === raw)?.[0] as Stats[K] | undefined
  if (value !== undefined)
    void updatePrefs({ stats: { ...prefs.value.stats, [key]: value } }, '统计偏好已保存')
}
function reset() {
  void updatePrefs({ stats: readStats() }, '已恢复统计显示默认值', true)
}
</script>
<template>
  <div class="nl-solo" :aria-busy="busy">
    <div class="nl-title">
      <h1>设置</h1>
      <div v-if="!demo" class="nl-data-links">
        <button class="nl-link" @click="jumpSettings('backup')"><Icon name="hard-drive" />备份</button>
        <button class="nl-link" data-act="sync:jump" @click="jumpSettings('sync')">
          <Icon :name="syncState.stage === 'error' || review ? 'circle-alert' : 'cloud'" />
          {{
            review
              ? '核对冲突'
              : linked && !syncState.authorized && !manualSync
                ? '重新连接'
                : dirty
                  ? '待同步'
                  : '云端同步'
          }}
        </button>
      </div>
    </div>
    <section class="nl-block nl-set nl-theme-picker">
      <div class="nl-block-title">
        <h2>主题</h2>
        <span class="nl-quiet">明暗跟随系统</span>
      </div>
      <div role="group" aria-label="主题" class="nl-themes">
        <button
          v-for="key in themes"
          :key="key"
          :data-theme="key"
          :data-act="'theme:' + key"
          :aria-pressed="theme === key"
          :disabled="busy"
          @click="theme !== key && updatePrefs({ theme: key })"
        >
          <span class="nl-palette" aria-hidden="true"><i /><i /><i /></span>
          <span>{{ themeLabels[key] }}</span>
          <Icon v-if="theme === key" name="check" />
        </button>
      </div>
    </section>
    <section class="nl-block nl-set">
      <h2>记录偏好</h2>
      <div class="nl-setting">
        <div><b>活动页默认显示</b><small>每次进入活动页时使用。临时切换不改变默认值。</small></div>
        <div class="nl-seg nl-default-tab" role="group" aria-label="活动页默认显示">
          <button
            v-for="tab in ['all', 'active'] as const"
            :key="tab"
            :class="{ on: activityTab === tab }"
            :aria-pressed="activityTab === tab"
            :data-act="'default-tab:' + tab"
            :disabled="busy"
            @click="activityTab !== tab && updatePrefs({ activityTab: tab })"
          >
            {{ tab === 'all' ? '全部' : '进行中' }}
          </button>
        </div>
      </div>
      <div class="nl-setting">
        <div><b>基础时间单位</b><small>设置时长滚轮的间隔。可在活动中单独调整。</small></div>
        <select
          id="base-unit"
          aria-label="基础时间单位"
          :value="prefs.step"
          :disabled="busy"
          @change="
            updatePrefs({ step: Number(($event.target as HTMLSelectElement).value) }, '基础单位已更新')
          "
        >
          <option v-for="n in steps" :value="n" :key="n">{{ n }} 分钟</option>
        </select>
      </div>
      <div class="nl-setting">
        <div><b>按分类展开周矩阵</b><small>已记录和置顶的活动都会出现。</small></div>
        <label class="nl-switch"
          ><input
            aria-label="按分类展开周矩阵"
            type="checkbox"
            id="by-cat"
            :checked="prefs.groups"
            :disabled="busy"
            @change="updatePrefs({ groups: !prefs.groups })" /><span
        /></label>
      </div>
    </section>
    <section class="nl-block nl-set nl-stat-prefs" aria-label="统计显示">
      <div class="nl-stat-head">
        <h2>统计显示</h2>
        <button
          class="nl-link"
          aria-label="恢复统计显示默认值"
          :disabled="!changed || busy"
          data-act="reset-prefs"
          @click="reset"
        >
          <Icon name="rotate-ccw" />恢复默认
        </button>
      </div>
      <p class="nl-quiet">偏好自动保存。从导航进入年轮时生效，临时切换不影响偏好。</p>
      <div class="nl-first-stat">
        <b>默认视图</b>
        <div class="nl-seg" role="group" aria-label="默认视图">
          <button
            v-for="[value, label] in statFields.mode[2]"
            :key="value"
            :class="{ on: value === prefs.stats.mode }"
            :disabled="busy"
            :aria-pressed="value === prefs.stats.mode"
            :data-act="'pref-mode:' + value"
            @click="stat('mode', value)"
          >
            {{ label }}
          </button>
        </div>
      </div>
      <template v-for="(group, i) in statGroups" :key="i">
        <div class="nl-stat-grid" :class="{ 'nl-sky-prefs': i === 1 }">
          <label class="nl-stat-pref" v-for="key in group" :key="key">
            <span>{{ statFields[key][1] }}</span>
            <select
              :data-pref="key"
              :value="String(prefs.stats[key])"
              :aria-label="statFields[key][1]"
              :disabled="busy"
              @change="stat(key, ($event.target as HTMLSelectElement).value)"
            >
              <option
                v-for="[value, label] in statFields[key][2]"
                :key="String(value)"
                :value="String(value)"
              >
                {{ label }}
              </option>
            </select>
          </label>
        </div>
        <p v-if="!i" class="nl-quiet nl-weight-note" role="status" :hidden="!prefs.stats.weighted">
          所选活动都未启用有效度时，显示记录时长。
        </p>
      </template>
    </section>
    <section class="nl-block nl-set" id="nl-backup" tabindex="-1">
      <h2>本地数据</h2>
      <div class="nl-setting">
        <div>
          <b>{{ demo ? '示例手记' : '我的手记' }}</b><small>{{
            demo
              ? '试记只在本次打开期间有效。个人数据不受影响。'
              : (native ? '保存在本机，卸载前请导出。' : '保存在此浏览器，清除站点数据前请导出。') +
                '备份包含备注，请妥善保管。'
          }}</small>
        </div>
        <span class="nl-quiet">{{ journal.activities.length }} 项活动</span>
      </div>
      <div v-if="!demo" class="nl-filetools">
        <button class="nl-secondary" :disabled="busy" data-act="download" @click="download">
          <Icon name="download" />导出备份
        </button>
        <button class="nl-secondary" :disabled="busy" data-act="upload" @click="upload?.click()">
          <Icon name="upload" />导入备份
        </button>
        <input
          hidden
          type="file"
          accept=".json,application/json"
          id="nl-upload"
          ref="upload"
          @change="chooseFile"
        />
        <button v-if="snapshot?.head.hasRecovery" class="nl-link" data-act="recovery" @click="recover">
          <Icon name="history" />恢复导入前副本
        </button>
      </div>
      <div class="nl-setting">
        <div>
          <b>{{ demo ? '结束体验' : '示例手记' }}</b><small>{{
            demo ? '返回个人手记会丢弃本次示例试记。' : '在独立的示例中体验周矩阵和年轮。'
          }}</small>
        </div>
        <button class="nl-secondary" data-act="demo" :disabled="busy" @click="switchDemo(!demo)">
          {{ demo ? '返回我的手记' : '查看示例' }}
        </button>
      </div>
    </section>
    <SyncPanel v-if="!demo" />
    <section v-if="!native" class="nl-block nl-set">
      <h2>离线与更新</h2>
      <div class="nl-setting">
        <div>
          <b>{{
            canUpdate
              ? '有新版本'
              : offline === 'ready'
                ? '离线资源已就绪'
                : offline === 'pending'
                  ? '正在缓存离线资源'
                  : '离线缓存不可用'
          }}</b>
          <small>{{
            canUpdate
              ? '更新将重新打开应用，已保存的手记保留。'
              : offline === 'ready'
                ? '可以在断网后重新打开。'
                : offline === 'failed'
                  ? '请联网后重试，并检查站点存储权限和可用空间。'
                  : '正在准备断网所需的文件。'
          }}</small>
        </div>
        <button v-if="canUpdate" class="nl-secondary" @click="activateUpdate" :disabled="busy">
          立即更新
        </button>
        <button
          v-else
          class="nl-link"
          @click="checkUpdate"
          :disabled="checking || offline === 'pending'"
        >
          <Icon name="refresh-cw" />{{
            checking ? '检查中…' : offline === 'failed' ? '重试缓存' : '检查更新'
          }}
        </button>
      </div>
      <div v-if="canInstall && offline === 'ready'" class="nl-setting">
        <div><b>安装年轮</b><small>从桌面或主屏幕直接打开这份手记。</small></div>
        <button class="nl-secondary" :disabled="busy" @click="installApp">安装应用</button>
      </div>
    </section>
    <section v-if="native" id="nl-update" tabindex="-1" class="nl-block nl-set">
      <h2>应用更新</h2>
      <div class="nl-setting">
        <div>
          <b>当前版本 {{ version }}（{{ androidVersionCode }}）</b>
          <small
            >打开同一签名的新版
            APK，选择「更新」。覆盖安装会保留手记和已保存的凭据。若只显示「已安装」，请先核对版本，不要卸载。</small
          >
        </div>
      </div>
    </section>
    <div class="nl-version">年轮 · v{{ version }} 试用版</div>
  </div>
</template>
