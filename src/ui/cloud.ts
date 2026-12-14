import { computed, reactive, shallowRef, watch } from 'vue'
import { type Key } from '../domain/model'
import { Conflict } from '../storage/repository'
import { authorize, forgetGoogle, hasSdk, prepareGoogle } from '../sync/auth'
import { openDrive } from '../sync/drive'
import { openS3, type S3Target } from '../sync/s3'
import type { S3Credentials } from '../sync/sigv4'
import { googleId, saveTarget } from './syncSettings'
import {
  SyncError,
  link,
  unlink,
  saveReview,
  synchronize,
  ensureOwner,
  type Account,
  type Provider,
  type Cloud,
  type Problem,
  type Review,
} from '../sync/service'
import {
  busy,
  confirmBox,
  demo,
  inform,
  modal,
  native,
  refresh,
  repository,
  snapshot,
  view,
} from './store'

type Stage =
  | 'idle'
  | 'probing'
  | 'preparing'
  | 'authorizing'
  | 'confirm'
  | 'linking'
  | 'running'
  | 'done'
  | 'review'
  | 'error'
  | 'disconnecting'
export const syncState = reactive({
  provider: 'drive' as Provider,
  stage: 'idle' as Stage,
  message: '',
  account: '',
  authorized: false,
})
export const review = shallowRef<Review | null>(null)
export const linked = computed(() => !demo.value && !!snapshot.value?.head.linked)
export const inFlight = computed(() =>
  ['probing', 'preparing', 'authorizing', 'linking', 'running', 'disconnecting'].includes(
    syncState.stage,
  ),
)
export const dirty = computed(
  () => linked.value && snapshot.value?.head.revision !== snapshot.value?.head.syncedRevision,
)
export const isS3 = computed(() => syncState.provider === 's3')
export const providerName = computed(() => (isS3.value ? 'S3' : 'Google Drive'))
// Keep routine background checks quiet. Only flag sync that needs attention.
export const syncNotice = computed(() => {
  if (!linked.value || inFlight.value) return
  if (review.value) return '同步有冲突，请核对版本'
  if (syncState.stage === 'confirm') return '请确认同步位置'
  if (!syncState.authorized)
    return (dirty.value ? '本机有修改尚未同步，请重新连接 ' : '请重新连接 ') + providerName.value
  if (syncState.stage === 'error') return providerName.value + ' 同步未完成'
})
const messages: Record<Problem, string> = {
  insecure: '请通过 HTTPS 或本机 localhost 地址打开年轮后再连接。',
  'google-script':
    '未能加载 Google 授权组件。请检查能否访问 accounts.google.com，以及浏览器的脚本限制。',
  's3-signature': 'S3 签名验证失败。请核对密钥、区域和服务地址。',
  's3-clock': '设备时间与 S3 服务相差过大，请校准系统时间后重试。',
  's3-bucket': '找不到此存储桶，请检查名称、服务地址和区域。',
  'wrong-account':
    '此手记已绑定另一个 Google 账号。请重新选择原账号。不同账号请使用独立的设备或浏览器资料。',
  unlinked: '当前手记尚未开启同步。',
  expired: '授权已过期，请重新授权。尚未同步的内容仍保存在本机。',
  denied: '未获得 Drive 应用数据权限。可稍后重新授权。',
  network: '网络暂时不可用。请联网后重试。',
  invalid: '无法校验同步文件或服务响应。请保留本地备份并确认两端版本一致。',
  quota: 'Google Drive 空间不足，请腾出空间后重试。',
  busy: '另一处正在同步，请稍后重试。',
  cancelled: '操作已取消，本机仍可继续记录。',
  configuration: native
    ? '请检查 Android 客户端的包名、签名证书、Drive API 和测试账号。'
    : '请启用 Drive API，核对 Web 客户端 ID、测试账号和已获授权的 JavaScript 来源 ' +
      location.origin +
      '。',
  unavailable: native
    ? '此设备需要可用的 Google Play 服务。可继续使用本地记录和文件备份。'
    : '未能打开 Google 授权窗口。请再次点击连接，若仍未打开，请允许此站点弹出窗口。',
}
const s3Messages: Partial<Record<Problem, string>> = {
  'wrong-account': '此手记已绑定另一处 S3 存储。请核对原服务地址、存储桶和目录。',
  network:
    '无法连接 S3。请检查网络、服务地址及存储桶是否已允许来自 ' +
    location.origin +
    ' 的跨域请求（CORS）。',
  denied: 'S3 拒绝访问。请检查凭据和此目录的列出、读取与写入权限。',
  expired: 'S3 凭据已过期，请重新连接。尚未同步的内容仍保存在本机。',
  quota: 'S3 存储空间不足，请检查配额。',
  configuration: '请检查 S3 地址、区域、存储桶、目录和凭据。仅本机可使用 HTTP。',
}
interface Session {
  cloud: Cloud & Account
  expiresAt: number
  epoch: string
}
let session: Session | undefined
let operation: AbortController | undefined
let retry: ReturnType<typeof setTimeout> | undefined
let expiry: ReturnType<typeof setTimeout> | undefined
let failures = 0
let started = false

function running(stage: Stage) {
  clearTimeout(retry)
  syncState.stage = stage
  syncState.message = ''
  operation = new AbortController()
  return operation.signal
}
function release() {
  clearTimeout(retry)
  clearTimeout(expiry)
  operation?.abort()
  operation = undefined
  if (!isS3.value && (session || syncState.stage === 'authorizing')) forgetGoogle()
  session = undefined
  failures = 0
  review.value = null
  Object.assign(syncState, { stage: 'idle', message: '', account: '', authorized: false })
}
function showError(code: Problem) {
  if (
    [
      'expired',
      'wrong-account',
      'denied',
      'unlinked',
      'configuration',
      's3-signature',
      's3-bucket',
    ].includes(code)
  )
    release()
  syncState.stage = 'error'
  syncState.message = (isS3.value && s3Messages[code]) || messages[code]
}
function failure(error: unknown, signal: AbortSignal) {
  if (signal.aborted) return
  operation = undefined
  if (error instanceof Conflict) {
    review.value = null
    syncState.stage = 'error'
    syncState.message = '手记已更新，将用最新内容重新核对。'
    schedule(1500)
    return
  }
  const code = error instanceof SyncError ? error.code : 'invalid'
  showError(code)
  if ((code === 'network' || code === 'busy') && session && syncState.authorized) {
    schedule(Math.min(120000, 5000 * 2 ** Math.min(5, failures++)))
  }
}
function schedule(ms: number) {
  if (
    !session ||
    !syncState.authorized ||
    !linked.value ||
    operation ||
    review.value ||
    document.hidden ||
    demo.value
  )
    return
  clearTimeout(retry)
  retry = setTimeout(() => void syncNow(true), ms)
}
export function selectProvider(provider: Provider) {
  if (linked.value || inFlight.value || syncState.stage === 'confirm' || demo.value) return
  release()
  syncState.provider = provider
}

interface S3Login {
  target: S3Target
  credentials: S3Credentials
  remember: boolean
}
export async function connect(login?: S3Login) {
  if (
    demo.value ||
    inFlight.value ||
    busy.value ||
    !snapshot.value ||
    syncState.authorized ||
    session ||
    isS3.value !== !!login
  )
    return
  if (!crypto.subtle) {
    showError('insecure')
    return
  }
  if (!navigator.onLine) {
    showError('network')
    return
  }
  const base = snapshot.value
  const signal = running(login ? 'probing' : hasSdk() ? 'authorizing' : 'preparing')
  try {
    let cloud: Cloud & Account
    let expiresAt = Infinity
    if (login) {
      const s3 = await openS3(login.target, login.credentials)
      ensureOwner(base, s3.owner, s3.provider)
      await s3.probe(signal)
      if (signal.aborted) return
      if (!saveTarget(login.remember ? login.target : null)) inform('无法保存地址偏好，本次仍可同步')
      cloud = s3
    } else {
      if (!hasSdk()) {
        await prepareGoogle(googleId.value, signal)
        if (signal.aborted) return
        syncState.stage = 'authorizing'
      }
      const grant = await authorize(googleId.value, signal)
      cloud = await openDrive(grant.token, signal)
      expiresAt = grant.expiresAt
    }
    if (signal.aborted || demo.value) return
    if (snapshot.value.head.epoch !== base.head.epoch) throw new SyncError('cancelled')
    ensureOwner(snapshot.value, cloud.owner, cloud.provider)
    session = { cloud, expiresAt, epoch: base.head.epoch }
    operation = undefined
    syncState.account = cloud.label
    syncState.stage = 'confirm'
    if (Number.isFinite(expiresAt))
      expiry = setTimeout(() => showError('expired'), Math.max(0, expiresAt - Date.now()))
  } catch (error) {
    if (!signal.aborted && syncState.stage === 'authorizing') forgetGoogle()
    failure(error, signal)
  }
}
export function cancelLogin() {
  if (!syncState.authorized) release()
}
export async function confirmAccount() {
  if (!session || syncState.stage !== 'confirm' || busy.value || demo.value) return
  const chosen = session,
    repo = repository(),
    signal = running('linking')
  try {
    const base = await repo.driver.read()
    if (signal.aborted) return
    if (chosen.epoch !== base.head.epoch) throw new SyncError('unlinked')
    await link(repo, base, chosen.cloud.owner, chosen.cloud.provider)
    await refresh()
    if (signal.aborted) return
    operation = undefined
    syncState.authorized = true
    syncState.stage = 'idle'
    await syncNow()
  } catch (error) {
    if (signal.aborted) return
    release()
    if (error instanceof SyncError) showError(error.code)
    else {
      syncState.stage = 'error'
      syncState.message = '未能关联，请确认本机手记后重试。'
    }
  }
}

async function exclusive<T>(fn: () => Promise<T>) {
  if (!navigator.locks) return fn()
  return navigator.locks.request('nianlun:drive', { ifAvailable: true }, (lock) => {
    if (!lock) throw new SyncError('busy')
    return fn()
  })
}
export async function syncNow(automatic = false) {
  if (!session || !syncState.authorized || !linked.value || operation || review.value || demo.value)
    return
  if (automatic && document.hidden) return
  if (busy.value || confirmBox.value || modal.value) {
    schedule(3000)
    return
  }
  if (Date.now() >= session.expiresAt) {
    showError('expired')
    return
  }
  if (!navigator.onLine) {
    showError('network')
    return
  }
  if (session.epoch !== snapshot.value?.head.epoch) {
    release()
    return
  }
  const signal = running('running'),
    repo = repository(),
    cloud = session.cloud
  try {
    const result = await exclusive(() => synchronize(repo, cloud, signal))
    if (signal.aborted) return
    await refresh()
    if (signal.aborted) return
    operation = undefined
    failures = 0
    if (result.type === 'review') {
      review.value = result
      syncState.stage = 'review'
      syncState.message = '同一项有不同修改，请逐项确认。'
      if (view.page !== 'settings') inform('同步需要确认，请在设置中核对版本')
      return
    }
    syncState.stage = 'done'
    syncState.message = result.renamed.length
      ? '已同步，同名项目已分别保留为 ' + result.renamed.join('、')
      : '已同步，两端已知的修改都已合并。'
    if (automatic && result.updated && view.page !== 'settings')
      inform('已从 ' + providerName.value + ' 更新手记')
    schedule(dirty.value ? 3500 : 90000)
  } catch (error) {
    failure(error, signal)
    if (!signal.aborted) await refresh()
  }
}
export async function resolveConflicts(choices: Map<Key, number>) {
  const current = review.value
  if (!session || !current || !linked.value || operation || busy.value) return
  const signal = running('running')
  try {
    const result = await saveReview(repository(), current, choices)
    if (signal.aborted) return
    review.value = null
    await refresh()
    if (signal.aborted) return
    operation = undefined
    syncState.stage = 'idle'
    if (result.renamed.length) inform('已为同名项目添加序号')
    await syncNow()
  } catch (error) {
    if (signal.aborted) return
    if (error instanceof Conflict) {
      failure(error, signal)
      await refresh()
      return
    }
    operation = undefined
    syncState.stage = 'review'
    syncState.message = '无法保存这些选择，请核对关联的活动、分类和本机空间后重试。'
  }
}
export async function disconnect() {
  if (busy.value || demo.value || !linked.value) return
  release()
  const repo = repository()
  const signal = running('disconnecting')
  try {
    const base = await repo.driver.read()
    if (signal.aborted) return
    if (base.head.linked) await unlink(repo, base)
    await refresh()
    if (signal.aborted) return
    operation = undefined
    syncState.stage = 'idle'
    syncState.message = '已断开，本机手记和云端文件均保留。'
  } catch {
    operation = undefined
    syncState.stage = 'error'
    syncState.message = '断开未保存，请重试。当前会话已停止同步。'
  }
}
export function startSync() {
  if (started) return
  started = true
  syncState.provider = snapshot.value?.head.provider ?? 'drive'
  watch(
    [demo, () => snapshot.value?.head.epoch, linked, () => snapshot.value?.head.provider],
    ([example, epoch, active, provider], [, previous, wasLinked]) => {
      const selected = provider ?? 'drive'
      if (
        example ||
        epoch !== previous ||
        (active && selected !== syncState.provider) ||
        (wasLinked && !active && syncState.stage !== 'disconnecting')
      ) {
        release()
        syncState.provider = selected
      }
    },
    { flush: 'sync' },
  )
  watch(snapshot, (next) => {
    if (!next || !session || operation || !syncState.authorized) return
    if (review.value && next.head.revision !== review.value.base.head.revision) {
      review.value = null
      syncState.stage = 'idle'
      syncState.message = '手记有新修改，将重新核对。'
    }
    if (dirty.value) schedule(3500)
  })
  window.addEventListener('online', () => schedule(400))
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) clearTimeout(retry)
    else schedule(1000)
  })
}
