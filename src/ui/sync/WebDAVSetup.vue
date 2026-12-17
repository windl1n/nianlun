<script setup lang="ts">
import { nextTick, reactive, ref } from 'vue'
import { normalizeWebDAV, WebDAVFieldError } from '../../sync/webdav'
import { cancelLogin, connect, hasSavedCredentials, inFlight, setup } from './controller'
import { busy, inform, native } from '../store'
import { Icon } from '../icons'

const target = reactive({ endpoint: '', folder: 'nianlun' })
const credentials = reactive({ username: '', password: '' })
const origin = location.origin
const persist = ref(true)
const invalid = ref<WebDAVFieldError['field']>()
const hints = {
  endpoint: '请填写完整的 HTTPS 服务地址，不含登录凭据、查询参数或片段。',
  folder: '请填写单个文件夹名，不能是 . 或 ..，不含斜线，最长 255 字节。',
  username: '请填写用户名，不含冒号和控制字符。',
  password: '请填写有效的应用密码。密码中的空格会保留。',
}
async function copyOrigin() {
  try {
    await navigator.clipboard.writeText(origin)
    inform('已复制当前来源')
  } catch {
    inform('请手动选择并复制当前来源')
  }
}
async function test() {
  invalid.value = undefined
  try {
    const input = normalizeWebDAV(target, credentials)
    await connect({ provider: 'webdav', ...input, persist: persist.value })
  } catch (error) {
    if (!(error instanceof WebDAVFieldError)) throw error
    invalid.value = error.field
    await nextTick()
    const field = document.getElementById('webdav-' + error.field)
    field?.focus({ preventScroll: true })
    field?.scrollIntoView({ block: 'center' })
  }
}
</script>
<template>
  <form
    class="nl-cloud-setup nl-webdav-setup"
    autocomplete="off"
    autocapitalize="none"
    spellcheck="false"
    @submit.prevent="test"
    @input="invalid = undefined"
  >
    <fieldset :disabled="inFlight || busy">
      <legend>存储位置</legend>
      <p>填入网盘或 NAS 的 WebDAV 地址。年轮只使用下方的专用目录，目录不存在时会在启用后创建。</p>
      <div class="nl-cloud-fields">
        <label class="nl-field nl-span">
          <span>服务地址（WebDAV）</span>
          <input
            id="webdav-endpoint"
            v-model="target.endpoint"
            :aria-invalid="invalid === 'endpoint'"
            type="url"
            placeholder="https://example.org/dav/"
            maxlength="2048"
            required
          />
          <small v-if="invalid === 'endpoint'" role="alert">{{ hints.endpoint }}</small>
          <small v-else
            >坚果云可填 <code>https://dav.jianguoyun.com/dav/</code>，使用第三方应用密码。</small
          >
        </label>
        <label class="nl-field nl-span">
          <span>专用目录</span>
          <input
            id="webdav-folder"
            v-model="target.folder"
            :aria-invalid="invalid === 'folder'"
            placeholder="nianlun"
            maxlength="255"
            required
          />
          <small v-if="invalid === 'folder'" role="alert">{{ hints.folder }}</small>
        </label>
      </div>
    </fieldset>
    <fieldset :disabled="inFlight || busy">
      <legend>访问凭据</legend>
      <div class="nl-cloud-fields">
        <label class="nl-field">
          <span>用户名</span>
          <input
            id="webdav-username"
            v-model="credentials.username"
            :aria-invalid="invalid === 'username'"
            autocomplete="off"
            required
            maxlength="256"
          />
          <small v-if="invalid === 'username'" role="alert">{{ hints.username }}</small>
        </label>
        <label class="nl-field">
          <span>应用密码</span>
          <input
            id="webdav-password"
            v-model="credentials.password"
            :aria-invalid="invalid === 'password'"
            type="password"
            autocomplete="new-password"
            required
            maxlength="1024"
          />
          <small v-if="invalid === 'password'" role="alert">{{ hints.password }}</small>
        </label>
      </div>
      <div class="nl-cloud-remember">
        <label class="nl-tick"
          ><input id="webdav-persist" v-model="persist" type="checkbox" />
          在本机加密保存地址和凭据</label
        >
      </div>
      <p v-if="persist">
        仅在信任的设备上启用。测试通过并确认后{{
          hasSavedCredentials ? '替换已保存的凭据' : '保存凭据'
        }}，断开关联时保留。
      </p>
      <p v-else>仅本次使用，重新打开后需手动连接。</p>
    </fieldset>
    <details v-if="!native">
      <summary>网页需要跨域访问（CORS）</summary>
      <p>请允许下面的网页来源。若服务商不支持跨域，可用 Android 应用直连。</p>
      <div class="nl-origin">
        <code>{{ origin }}</code>
        <button type="button" class="nl-link" @click="copyOrigin">复制来源</button>
      </div>
      <p>允许 OPTIONS 预检和以下方法、请求头。已手动创建专用目录时无需 MKCOL。</p>
      <pre>
PROPFIND, MKCOL, GET, PUT
Authorization, Depth, Content-Type, If-Match, If-None-Match</pre>
    </details>
    <div class="nl-setup-actions">
      <button v-if="setup.stage === 'probing'" type="button" class="nl-link" @click="cancelLogin">
        取消检查
      </button>
      <button type="submit" class="nl-pri" :disabled="busy || inFlight" data-act="webdav:connect">
        <Icon name="link" />{{ setup.stage === 'probing' ? '检查中…' : '测试连接' }}
      </button>
    </div>
  </form>
</template>
