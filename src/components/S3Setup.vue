<script setup lang="ts">
import { nextTick, reactive, ref } from 'vue'
import { defaultTarget, normalizeTarget, TargetError, type S3Target } from '../sync/s3'
import { connect, inFlight, syncState, cancelLogin } from '../ui/cloud'
import { savedTarget, saveTarget } from '../ui/syncSettings'
import { busy, inform } from '../ui/store'
import { Icon } from '../ui/icons'

const cors = JSON.stringify(
  [
    {
      AllowedOrigins: [location.origin],
      AllowedMethods: ['GET', 'PUT'],
      AllowedHeaders: ['Authorization', 'Content-Type', 'x-amz-*', 'If-Match', 'If-None-Match'],
      MaxAgeSeconds: 600,
    },
  ],
  null,
  2,
)
async function copyCors() {
  try {
    await navigator.clipboard.writeText(cors)
    inform('已复制此网页的 CORS 规则')
  } catch {
    inform('请手动选择并复制下方规则')
  }
}
const target = reactive({ ...(savedTarget.value ?? defaultTarget) })
const remember = ref(true)
const keys = reactive({ accessKeyId: '', secretAccessKey: '', sessionToken: '' })
const invalid = ref<keyof S3Target>()
const hints = {
  endpoint: '请填写 HTTPS 服务地址，不含桶名、路径或参数。仅本机测试可用 HTTP。',
  bucket: '桶名应为 3–63 位小写字母、数字、短横线或点，首尾为字母或数字，不能是 IP 地址或含连续的点。',
  region: '请填写签名区域，例如 us-east-1，使用小写字母、数字和短横线。',
  prefix: '请使用专用目录，例如 nianlun。避免空目录、.、.. 和反斜线，最长 950 字节。',
  pathStyle: '本机、IP 地址和带点的桶名请使用路径式。',
}
function forget() {
  if (saveTarget(null)) {
    Object.assign(target, defaultTarget)
    Object.assign(keys, { accessKeyId: '', secretAccessKey: '', sessionToken: '' })
    invalid.value = undefined
    cancelLogin()
    inform('已清除本机保存的地址')
  } else inform('无法清除地址，请检查存储权限')
}
async function test() {
  invalid.value = undefined
  try {
    const normalized = normalizeTarget(target)
    await connect({ target: normalized, credentials: { ...keys }, remember: remember.value })
  } catch (e) {
    if (!(e instanceof TargetError)) throw e
    invalid.value = e.field
    await nextTick()
    const field = document.querySelector<HTMLElement>('.nl-s3-fields [aria-invalid="true"]')
    field?.focus({ preventScroll: true })
    field?.scrollIntoView({ block: 'center' })
  }
}
</script>
<template>
  <form
    class="nl-cloud-setup nl-s3-setup"
    autocomplete="off"
    autocapitalize="none"
    spellcheck="false"
    @submit.prevent="test"
    @input="invalid = undefined"
  >
    <fieldset :disabled="inFlight || busy">
      <legend>存储位置</legend>
      <p>使用已建好的私有桶。AWS 可留空服务地址，按区域自动选择。MinIO 等填服务地址，不含桶名。</p>
      <div class="nl-s3-fields">
        <label class="nl-field nl-span">
          <span>服务地址（Endpoint）</span>
          <input
            id="s3-endpoint"
            :aria-invalid="invalid === 'endpoint'"
            v-model="target.endpoint"
            type="url"
            maxlength="512"
            placeholder="留空使用 AWS，或填 https://…"
          />
          <small v-if="invalid === 'endpoint'" role="alert">{{ hints.endpoint }}</small>
        </label>
        <label class="nl-field">
          <span>存储桶（Bucket）</span>
          <input
            id="s3-bucket"
            :aria-invalid="invalid === 'bucket'"
            v-model="target.bucket"
            placeholder="my-journal"
            required
            maxlength="63"
          />
          <small v-if="invalid === 'bucket'" role="alert">{{ hints.bucket }}</small>
        </label>
        <label class="nl-field">
          <span>区域（Region）</span>
          <input
            id="s3-region"
            :aria-invalid="invalid === 'region'"
            v-model="target.region"
            placeholder="us-east-1"
            required
            maxlength="63"
          />
          <small v-if="invalid === 'region'" role="alert">{{ hints.region }}</small>
        </label>
        <label class="nl-field">
          <span>专用目录（Prefix）</span>
          <input
            id="s3-prefix"
            v-model="target.prefix"
            :aria-invalid="invalid === 'prefix'"
            required
            maxlength="950"
          />
          <small v-if="invalid === 'prefix'" role="alert">{{ hints.prefix }}</small>
        </label>
        <label class="nl-field">
          <span>寻址方式</span>
          <select id="s3-style" v-model="target.pathStyle" :aria-invalid="invalid === 'pathStyle'">
            <option :value="true">路径式 · 服务地址/桶名</option>
            <option :value="false">虚拟主机式 · 桶名.域名</option>
          </select>
          <small v-if="invalid === 'pathStyle'" role="alert">{{ hints.pathStyle }}</small>
        </label>
      </div>
      <div class="nl-s3-remember">
        <label class="nl-tick"><input type="checkbox" v-model="remember" />在本机记住存储位置</label>
        <button v-if="savedTarget" type="button" class="nl-link" @click="forget">清除地址</button>
      </div>
    </fieldset>
    <fieldset :disabled="inFlight || busy">
      <legend>访问凭据</legend>
      <p>建议使用仅能列出、读写此目录的临时凭据。关闭或刷新后需要重新输入。</p>
      <div class="nl-s3-fields">
        <label class="nl-field">
          <span>Access Key ID</span>
          <input
            id="s3-access-key"
            v-model="keys.accessKeyId"
            required
            maxlength="128"
            autocomplete="off"
          />
        </label>
        <label class="nl-field">
          <span>Secret Access Key</span>
          <input
            id="s3-secret-key"
            type="password"
            v-model="keys.secretAccessKey"
            required
            maxlength="512"
            autocomplete="new-password"
          />
        </label>
        <label class="nl-field nl-span">
          <span>Session Token（临时凭据填写）</span>
          <input id="s3-session-token" type="password" v-model="keys.sessionToken" autocomplete="off" />
        </label>
      </div>
    </fieldset>
    <details>
      <summary>如何设置跨域访问（CORS）</summary>
      <p>在桶的跨域设置中添加当前来源的规则，保留已有规则。以下是 AWS 控制台格式。请保持桶为私有。</p>
      <button type="button" class="nl-link" @click="copyCors">复制 CORS 规则</button>
      <pre>{{ cors }}</pre>
    </details>
    <div class="nl-setup-actions">
      <button v-if="syncState.stage === 'probing'" type="button" class="nl-link" @click="cancelLogin">
        取消检查
      </button>
      <button type="submit" class="nl-pri" :disabled="busy || inFlight" data-act="s3:connect">
        <Icon name="link" />{{ inFlight ? '检查中…' : '测试连接' }}
      </button>
    </div>
  </form>
</template>
