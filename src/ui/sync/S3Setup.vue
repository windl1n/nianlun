<script setup lang="ts">
import { computed, nextTick, reactive, ref } from 'vue'
import { defaultTarget, normalizeTarget, TargetError, type S3Target } from '../../sync/s3'
import { connect, hasSavedCredentials, inFlight, setup, cancelLogin } from './controller'
import { savedTarget, saveTarget } from './settings'
import { busy, inform } from '../store'
import { Icon } from '../icons'

const target = reactive({ ...(savedTarget.value ?? defaultTarget) })
const origin = location.origin
const qiniuRegion = computed(() =>
  /^(?:https?:\/\/)?(?:[a-z0-9.-]+\.)?s3\.([a-z0-9-]+)\.qiniucs\.com(?:\/.*)?$/i
    .exec(target.endpoint.trim())?.[1]
    ?.toLowerCase(),
)
// Kodo requires each allowed header on its own line and rejects partial wildcards.
const qiniuHeaders = [
  'Authorization',
  'Content-Type',
  'x-amz-content-sha256',
  'x-amz-date',
  'x-amz-security-token',
  'If-Match',
  'If-None-Match',
].join('\n')
const cors = JSON.stringify(
  [
    {
      AllowedOrigins: [origin],
      AllowedMethods: ['GET', 'PUT'],
      AllowedHeaders: ['Authorization', 'Content-Type', 'x-amz-*', 'If-Match', 'If-None-Match'],
      MaxAgeSeconds: 600,
    },
  ],
  null,
  2,
)
async function copyCors(text: string, label: string) {
  try {
    await navigator.clipboard.writeText(text)
    inform('已复制' + label)
  } catch {
    inform('请手动选择并复制跨域设置')
  }
}
const remember = ref(true)
const persist = ref(true)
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
    await connect({
      provider: 's3',
      target: normalized,
      credentials: { ...keys },
      remember: remember.value,
      persist: remember.value && persist.value,
    })
  } catch (e) {
    if (!(e instanceof TargetError)) throw e
    invalid.value = e.field
    await nextTick()
    const field = document.querySelector<HTMLElement>('.nl-cloud-fields [aria-invalid="true"]')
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
      <div class="nl-cloud-fields">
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
          <small v-if="qiniuRegion">
            七牛云请填 <code>https://s3.{{ qiniuRegion }}.qiniucs.com</code>，桶名用「空间概览」里的 S3
            空间名。
          </small>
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
          <small v-else-if="qiniuRegion && target.region.trim() !== qiniuRegion">
            此七牛云地址对应的区域为 <code>{{ qiniuRegion }}</code>。
          </small>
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
      <div class="nl-cloud-remember">
        <label class="nl-tick"><input type="checkbox" v-model="remember" />在本机记住存储位置</label>
        <button v-if="savedTarget" type="button" class="nl-link" @click="forget">清除地址</button>
      </div>
    </fieldset>
    <fieldset :disabled="inFlight || busy">
      <legend>访问凭据</legend>
      <p>请使用仅可列出、读写此目录的凭据。临时凭据到期后需更换。</p>
      <div class="nl-cloud-fields">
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
      <div v-if="remember" class="nl-cloud-remember">
        <label class="nl-tick">
          <input id="s3-persist" v-model="persist" type="checkbox" />
          在本机加密保存凭据
        </label>
      </div>
      <p v-if="remember && persist">
        仅在信任的设备上启用。测试通过并确认后{{
          hasSavedCredentials ? '替换已保存的凭据' : '保存凭据'
        }}，断开关联时保留。
      </p>
      <p v-else>本次输入的凭据仅在当前会话使用，重新打开后需手动连接。</p>
    </fieldset>
    <details>
      <summary>如何设置跨域访问（CORS）</summary>
      <template v-if="qiniuRegion">
        <p>在七牛云「空间设置 → 跨域设置」中核对规则。保留已有来源，空间保持私有。</p>
        <div class="nl-origin">
          <code>{{ origin }}</code>
          <button type="button" class="nl-link" @click="copyCors(origin, '当前来源')">复制来源</button>
        </div>
        <p>允许 Methods 勾选 GET 和 PUT。暴露 Headers 可留空，缓存时间可填 600 秒。</p>
        <p>允许 Headers 每行填一个，粘贴下方列表。</p>
        <button type="button" class="nl-link" @click="copyCors(qiniuHeaders, '允许的请求头')">
          复制允许的请求头
        </button>
        <pre>{{ qiniuHeaders }}</pre>
      </template>
      <template v-else>
        <p>在桶的跨域设置中添加当前来源的规则，保留已有规则。以下是 AWS 控制台格式。请保持桶为私有。</p>
        <button type="button" class="nl-link" @click="copyCors(cors, '此网页的 CORS 规则')">
          复制 CORS 规则
        </button>
        <pre>{{ cors }}</pre>
      </template>
    </details>
    <div class="nl-setup-actions">
      <button v-if="setup.stage === 'probing'" type="button" class="nl-link" @click="cancelLogin">
        取消检查
      </button>
      <button type="submit" class="nl-pri" :disabled="busy || inFlight" data-act="s3:connect">
        <Icon name="link" />{{ setup.stage === 'probing' ? '检查中…' : '测试连接' }}
      </button>
    </div>
  </form>
</template>
