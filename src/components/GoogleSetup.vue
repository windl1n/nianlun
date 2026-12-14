<script setup lang="ts">
import { ref } from 'vue'
import { validGoogleId } from '../sync/googleId'
import { defaultGoogleId, googleId, setGoogleId } from '../ui/syncSettings'
import { inform } from '../ui/store'
import { cancelLogin } from '../ui/cloud'

const emit = defineEmits<{ close: [] }>()
const origin = location.origin
const localPort = location.hostname === 'localhost' && location.protocol === 'http:' && location.port
const id = ref(googleId.value)
const error = ref('')
const invalid = ref(false)
function clearError() {
  error.value = ''
  invalid.value = false
}
function save(clear = false) {
  const value = clear ? '' : id.value.trim()
  if (!clear && !validGoogleId(value)) {
    invalid.value = true
    error.value = '请填写以 .apps.googleusercontent.com 结尾的 Web 客户端 ID。不要输入客户端密钥。'
    return
  }
  cancelLogin()
  if (!setGoogleId(value)) inform('无法保存设置，新的客户端 ID 仅本次有效')
  else inform(value ? '已保存 Google 客户端 ID' : '已恢复网页默认配置')
  emit('close')
}
async function copyOrigin() {
  try {
    await navigator.clipboard.writeText(origin)
    inform('已复制当前来源')
  } catch {
    error.value = '请手动复制上方的完整来源。'
  }
}
</script>
<template>
  <form class="nl-cloud-setup" @submit.prevent="save()">
    <p>网页已提供 Google 客户端。只有使用自己的 Google Cloud 项目时才需要修改。</p>
    <p>
      在 Google Cloud 项目中<a
        href="https://console.cloud.google.com/apis/library/drive.googleapis.com"
        target="_blank"
        rel="noreferrer"
        >启用 Drive API</a
      >，再<a href="https://console.cloud.google.com/auth/clients" target="_blank" rel="noreferrer"
        >创建 Web 应用客户端</a
      >。将下方地址加入「已获授权的 JavaScript 来源」，不要加页面路径。
      <template v-if="localPort">本机测试还需添加 <code>http://localhost</code>。</template>
    </p>
    <div class="nl-origin">
      <code>{{ origin }}</code>
      <button type="button" class="nl-link" @click="copyOrigin">复制来源</button>
    </div>
    <label class="nl-field">
      <span>Google Web 客户端 ID</span>
      <input
        id="google-client-id"
        v-model="id"
        type="text"
        required
        autocomplete="off"
        autocapitalize="none"
        spellcheck="false"
        maxlength="256"
        placeholder="…apps.googleusercontent.com"
        :aria-invalid="invalid"
        aria-describedby="google-id-help"
        @input="clearError"
      />
    </label>
    <p id="google-id-help">
      只填公开 ID，无需客户端密钥。各设备用同一项目。项目处于测试状态时，请将账号加入测试用户。
    </p>
    <p v-if="error" class="nl-drive-msg warn" role="alert">{{ error }}</p>
    <div class="nl-setup-actions">
      <button v-if="googleId !== defaultGoogleId" type="button" class="nl-link" @click="save(true)">
        恢复默认
      </button>
      <button type="button" class="nl-link" @click="emit('close')">取消</button>
      <button class="nl-pri" type="submit" data-act="drive:save-id">保存 ID</button>
    </div>
  </form>
</template>
