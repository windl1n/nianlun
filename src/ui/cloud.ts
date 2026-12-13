import { computed, reactive, shallowRef, watch } from 'vue'
import { type Key } from '../domain/model'
import { Conflict } from '../storage/repository'
import { authorize, forgetGoogle, hasSdk, prepareGoogle } from '../sync/auth'
import { openDrive, type Account } from '../sync/drive'
import {
  SyncError,
  link,
  unlink,
  saveReview,
  synchronize,
  ensureOwner,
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
  | 'preparing'
  | 'authorizing'
  | 'confirm'
  | 'linking'
  | 'running'
  | 'done'
  | 'review'
  | 'error'
  | 'disconnecting'
export const drive = reactive({
  stage: 'idle' as Stage,
  message: '',
  sdk: hasSdk(),
  account: '',
  authorized: false,
})
export const review = shallowRef<Review | null>(null)
export const linked = computed(() => !demo.value && !!snapshot.value?.head.linked)
export const inFlight = computed(() =>
  ['preparing', 'authorizing', 'linking', 'running', 'disconnecting'].includes(drive.stage),
)
export const dirty = computed(
  () => linked.value && snapshot.value?.head.revision !== snapshot.value?.head.syncedRevision,
)
const messages: Record<Problem, string> = {
  'wrong-account':
    '此手记已绑定另一个 Google 账号。请重新选择原账号。不同账号请使用独立的设备或浏览器资料。',
  unlinked: '当前手记尚未连接 Google Drive。',
  expired: '授权已过期，请重新授权。尚未同步的内容仍保存在本机。',
  denied: '未获得 Drive 应用数据权限。可稍后重新授权。',
  network: '网络暂时不可用。请联网后重试。',
  invalid: '无法校验同步文件或服务响应。请保留本地备份并确认两端版本一致。',
  quota: 'Google Drive 空间不足，请腾出空间后重试。',
  busy: '另一处正在同步，请稍后重试。',
  cancelled: '操作已取消，本机仍可继续记录。',
  configuration: '请检查 Google 客户端、Drive API 和测试账号配置。',
  unavailable: native
    ? '此设备需要可用的 Google Play 服务。可继续使用本地记录和文件备份。'
    : '无法打开授权窗口。请允许此站点弹出窗口后重试。',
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
  drive.stage = stage
  drive.message = ''
  operation = new AbortController()
  return operation.signal
}
function release() {
  clearTimeout(retry)
  clearTimeout(expiry)
  operation?.abort()
  operation = undefined
  if (session || drive.authorized || drive.stage === 'authorizing') forgetGoogle()
  session = undefined
  failures = 0
  review.value = null
  Object.assign(drive, { stage: 'idle', message: '', account: '', authorized: false })
}
function showError(code: Problem) {
  if (['expired', 'wrong-account', 'denied', 'unlinked', 'configuration'].includes(code)) release()
  drive.stage = 'error'
  drive.message = messages[code]
}
function failure(error: unknown, signal: AbortSignal) {
  if (signal.aborted) return
  operation = undefined
  if (error instanceof Conflict) {
    review.value = null
    drive.stage = 'error'
    drive.message = '手记已更新，将用最新内容重新核对。'
    schedule(1500)
    return
  }
  const code = error instanceof SyncError ? error.code : 'invalid'
  showError(code)
  if ((code === 'network' || code === 'busy') && session && drive.authorized) {
    schedule(Math.min(120000, 5000 * 2 ** Math.min(5, failures++)))
  }
}
function schedule(ms: number) {
  if (
    !session ||
    !drive.authorized ||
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
export async function connect() {
  if (
    demo.value ||
    inFlight.value ||
    busy.value ||
    !snapshot.value ||
    (linked.value && drive.authorized)
  )
    return
  if (!navigator.onLine) {
    showError('network')
    return
  }
  const base = snapshot.value
  const signal = running(hasSdk() ? 'authorizing' : 'preparing')
  try {
    if (!hasSdk()) {
      await prepareGoogle(signal)
      if (signal.aborted) return
      drive.sdk = true
      drive.stage = 'idle'
      drive.message = '授权组件已就绪，请选择 Google 账号。'
      operation = undefined
      return
    }
    const grant = await authorize(signal)
    const cloud = await openDrive(grant.token, signal)
    if (signal.aborted || demo.value) return
    ensureOwner(base, cloud.owner)
    if (snapshot.value.head.epoch !== base.head.epoch) throw new SyncError('cancelled')
    session = { cloud, expiresAt: grant.expiresAt, epoch: base.head.epoch }
    operation = undefined
    drive.account = cloud.label
    drive.stage = 'confirm'
    expiry = setTimeout(() => showError('expired'), Math.max(0, grant.expiresAt - Date.now()))
  } catch (error) {
    if (!signal.aborted && drive.stage === 'authorizing') forgetGoogle()
    failure(error, signal)
  }
}
export function cancelLogin() {
  if (!drive.authorized) release()
}
export async function confirmAccount() {
  if (!session || drive.stage !== 'confirm' || busy.value || demo.value) return
  const chosen = session,
    repo = repository(),
    signal = running('linking')
  try {
    const base = await repo.driver.read()
    if (signal.aborted) return
    if (chosen.epoch !== base.head.epoch) throw new SyncError('unlinked')
    await link(repo, base, chosen.cloud.owner)
    await refresh()
    if (signal.aborted) return
    operation = undefined
    drive.authorized = true
    drive.stage = 'idle'
    await syncNow()
  } catch (error) {
    if (!signal.aborted) release()
    if (error instanceof SyncError) showError(error.code)
    else {
      drive.stage = 'error'
      drive.message = '未能关联，请确认本机手记后重试。'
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
  if (!session || !drive.authorized || !linked.value || operation || review.value || demo.value) return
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
      drive.stage = 'review'
      drive.message = '同一项有不同修改，请逐项确认。'
      if (view.page !== 'settings') inform('同步需要确认，请在设置中核对版本')
      return
    }
    drive.stage = 'done'
    drive.message = result.renamed.length
      ? '已同步，同名项目已分别保留为 ' + result.renamed.join('、')
      : '已同步，两端已知的修改都已合并。'
    if (automatic && result.updated && view.page !== 'settings') inform('已从 Google Drive 更新手记')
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
    drive.stage = 'idle'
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
    drive.stage = 'review'
    drive.message = '无法保存这些选择，请核对关联的活动、分类和本机空间后重试。'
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
    drive.stage = 'idle'
    drive.message = '已断开，本机手记和云端文件均保留。'
  } catch {
    operation = undefined
    drive.stage = 'error'
    drive.message = '断开未保存，请重试。当前会话已停止同步。'
  }
}
export function startDrive() {
  if (started) return
  started = true
  watch(
    [demo, () => snapshot.value?.head.epoch, linked],
    ([example, epoch, active], [, previous, wasLinked]) => {
      if (example || epoch !== previous || (wasLinked && !active && drive.stage !== 'disconnecting'))
        release()
    },
    { flush: 'sync' },
  )
  watch(snapshot, (next) => {
    if (!next || !session || operation || !drive.authorized) return
    if (review.value && next.head.revision !== review.value.base.head.revision) {
      review.value = null
      drive.stage = 'idle'
      drive.message = '手记有新修改，将重新核对。'
    }
    if (dirty.value) schedule(3500)
  })
  window.addEventListener('online', () => schedule(400))
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) clearTimeout(retry)
    else schedule(1000)
  })
}
