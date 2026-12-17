<script setup lang="ts">
import { ref, shallowRef } from 'vue'
import Sheet from '../components/Sheet.vue'
import { adopt, busy, close, failure, inform, repository, snapshot } from '../store'
import { saveJSON } from '../files'
import { openSaved, sealCredentials, type Login } from '../../storage/credentials'
import { exportCredentials, importCredentials, MIN_PASSPHRASE } from '../../storage/credentialBackup'
import { binding, ensureOwner, saveInactive, SyncError } from '../../sync/service'
import { openCloud } from './session'
import { connect, firstService, online, providerName, selectProvider, setup } from './controller'
import { syncErrorMessage } from './messages'

const props = defineProps<{ file?: File }>()
const base = snapshot.value!
const provider = setup.provider
const service = providerName.value
const canEnable = firstService.value && online.value
const enable = ref(canEnable)
const password = ref('')
const repeat = ref('')
const preview = shallowRef<{ login: Login; owner: string; label: string }>()
const error = (message: string) => {
  failure.value = { message }
}

async function backup() {
  if (password.value.trim().length < MIN_PASSPHRASE)
    return error('请使用至少 ' + MIN_PASSPHRASE + ' 个字符的独立备份口令。')
  if (password.value !== repeat.value) return error('两次输入的口令不同，请重新核对。')
  const { head } = await repository().driver.read()
  const { saved, owner } = binding(head, provider)
  if (!saved || !owner || saved.iv !== binding(base.head, provider).saved?.iv)
    return error('已保存的凭据有变化，请关闭后重试。')
  const login = await openSaved(saved, provider, owner)
  const cloud = await openCloud(login)
  if (cloud.owner !== owner) throw new Error('invalid credentials')
  const text = await exportCredentials(login, password.value)
  return saveJSON('年轮凭据-' + service, text)
}

async function unlock(file: File) {
  const login = await importCredentials(await file.text(), password.value)
  const cloud = await openCloud(login)
  if (base.head.linked && base.head.provider === login.provider)
    return error('此服务正在使用。请先断开该服务，再导入它的凭据。')
  try {
    ensureOwner(base, cloud.owner, cloud.provider)
  } catch (reason) {
    if (reason instanceof SyncError) return error(syncErrorMessage(reason.code, cloud.provider, false))
    throw reason
  }
  password.value = ''
  preview.value = { login, owner: cloud.owner, label: cloud.label }
}

async function restore() {
  const { login, owner } = preview.value!
  const { provider } = login
  // Saving the file never activates a service. A successful probe still needs confirmation.
  const sealed = { ...(await sealCredentials(login, owner)), owner }
  adopt(await saveInactive(repository(), base, provider, sealed))
  selectProvider(provider)
  if (!enable.value) inform('凭据已保存。点「启用同步」核对位置并连接。')
  return true
}

async function submit() {
  if (busy.value) return
  busy.value = true
  failure.value = null
  let done = false
  try {
    if (preview.value) done = await restore()
    else if (props.file) await unlock(props.file)
    else done = !!(await backup())
  } catch {
    error(
      preview.value
        ? '无法保存。请检查本机存储或手记是否已变化，关闭后重试。'
        : props.file
          ? '无法解密。请核对备份口令和凭据文件，原凭据未改动。'
          : '无法导出。请检查本机凭据、可用空间和文件访问权限。',
    )
  } finally {
    busy.value = false
    if (done) close()
  }
  if (done && preview.value && enable.value) await connect('enable')
}
</script>
<template>
  <Sheet :title="file ? '导入凭据' : '导出 ' + service + ' 凭据'" @submit="submit">
    <template v-if="preview">
      <dl class="nl-preview">
        <dt>服务</dt>
        <dd>{{ preview.login.provider === 's3' ? 'S3' : 'WebDAV' }}</dd>
        <dt>存储位置</dt>
        <dd>{{ preview.label }}</dd>
      </dl>
      <p class="nl-confirm-copy">
        {{
          binding(base.head, preview.login.provider).saved ? '将替换这台设备上该服务已保存的凭据。' : ''
        }}
        请核对地址，只导入自己信任的备份。{{
          enable ? '测试只检查目录，确认启用后才合并手记。' : '仅在本机保存，不连接此服务，不修改手记。'
        }}
      </p>
      <label v-if="canEnable" class="nl-tick">
        <input type="checkbox" id="credentials-enable" v-model="enable" :disabled="busy" />
        保存后测试连接，确认位置后启用
      </label>
    </template>
    <template v-else>
      <p v-if="file" class="nl-confirm-copy">输入导出时设置的口令。解密后请先核对存储位置。</p>
      <p v-else class="nl-confirm-copy">
        仅导出本机已保存的
        {{ service }} 地址和凭据，不含手记。请设置独立口令并与文件分开保管。忘记口令将无法解密此文件。
      </p>
      <div class="nl-formbody">
        <label class="nl-field">
          <span>备份口令</span>
          <input
            id="credentials-passphrase"
            type="password"
            v-model="password"
            required
            :placeholder="file ? '请输入备份口令' : '至少 ' + MIN_PASSPHRASE + ' 个字符'"
            autocomplete="new-password"
            :disabled="busy"
          />
        </label>
        <label v-if="!file" class="nl-field">
          <span>再次输入口令</span>
          <input
            id="credentials-repeat"
            type="password"
            v-model="repeat"
            required
            autocomplete="new-password"
            :disabled="busy"
          />
        </label>
      </div>
    </template>
    <div class="nl-formrow">
      <button type="button" class="nl-secondary" :disabled="busy" @click="close">取消</button>
      <button type="submit" class="nl-pri" :disabled="busy">
        {{
          busy
            ? '处理中…'
            : preview
              ? enable
                ? '保存并测试'
                : '确认保存'
              : file
                ? '解密并核对'
                : '加密导出'
        }}
      </button>
    </div>
  </Sheet>
</template>
