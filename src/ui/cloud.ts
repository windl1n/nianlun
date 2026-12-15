import { computed, reactive, ref, shallowRef, watch } from 'vue'
import { type Key } from '../domain/model'
import { Conflict, type SealedS3, type Snapshot } from '../storage/repository'
import { openSavedS3, sealS3, type S3Login } from '../storage/s3Credentials'
import { authorize, forgetGoogle, hasSdk, prepareGoogle } from '../sync/auth'
import { openDrive } from '../sync/drive'
import { openS3 } from '../sync/s3'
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
  adopt,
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
  | 'restoring'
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
  savingS3: false,
})
export const review = shallowRef<Review | null>(null)
export const linked = computed(() => !demo.value && !!snapshot.value?.head.linked)
export const online = ref(navigator.onLine)
export const manualSync = computed(() => !!snapshot.value?.head.manualSync)
export const inFlight = computed(() =>
  ['probing', 'restoring', 'preparing', 'authorizing', 'linking', 'running', 'disconnecting'].includes(
    syncState.stage,
  ),
)
export const dirty = computed(
  () => linked.value && snapshot.value?.head.revision !== snapshot.value?.head.syncedRevision,
)
export const isS3 = computed(() => syncState.provider === 's3')
export const hasSavedS3 = computed(() => !!snapshot.value?.head.savedS3)
export const canResumeS3 = computed(
  () => isS3.value && linked.value && hasSavedS3.value && !!snapshot.value?.head.autoS3,
)
export const providerName = computed(() => (isS3.value ? 'S3' : 'Google Drive'))
// Keep routine background checks quiet. Only flag sync that needs attention.
export const syncNotice = computed(() => {
  if (!linked.value || inFlight.value) return
  if (review.value) return '同步有冲突，请核对版本'
  if (syncState.stage === 'confirm') return '请确认同步位置'
  if (manualSync.value && syncState.stage === 'idle') return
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
  's3-vault': '本机无法解密已保存的凭据。请重新输入并确认存储位置。本机手记未受影响。',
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
    ' 的 GET、PUT 及签名请求头。请核对跨域设置中的「允许 Headers」。',
  denied: 'S3 拒绝访问。请检查凭据和此目录的列出、读取与写入权限。',
  expired: 'S3 凭据已过期，请重新连接。尚未同步的内容仍保存在本机。',
  quota: 'S3 存储空间不足，请检查配额。',
  configuration: '请检查 S3 地址、区域、存储桶、目录和凭据。仅本机可使用 HTTP。',
}
interface Session {
  cloud: Cloud & Account
  expiresAt: number
  epoch: string
  pendingS3?: S3Login
  savedS3?: SealedS3
}
let session: Session | undefined
let operation: AbortController | undefined
let retry: ReturnType<typeof setTimeout> | undefined
let expiry: ReturnType<typeof setTimeout> | undefined
let failures = 0
let started = false
let retryRestore = false
const retryDelay = () => Math.min(120000, 5000 * 2 ** Math.min(5, failures++))

function running(stage: Stage) {
  clearTimeout(retry)
  retryRestore = false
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
  if (!isS3.value && (session || syncState.stage === 'authorizing')) void forgetGoogle()
  session = undefined
  failures = 0
  retryRestore = false
  review.value = null
  Object.assign(syncState, {
    stage: 'idle',
    message: '',
    account: '',
    authorized: false,
    savingS3: false,
  })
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
  syncState.message =
    code === 'network' && !navigator.onLine
      ? syncState.authorized
        ? '当前离线，修改已保存在本机。'
        : '当前离线，请联网后重试。'
      : (isS3.value && s3Messages[code]) || messages[code]
}
function failure(error: unknown, signal: AbortSignal) {
  if (signal.aborted) return
  operation = undefined
  if (error instanceof Conflict) {
    review.value = null
    syncState.stage = 'error'
    syncState.message = manualSync.value
      ? '手记已更新，请再次同步。'
      : '手记已更新，将用最新内容重新核对。'
    schedule(1500)
    return
  }
  const code = error instanceof SyncError ? error.code : 'invalid'
  showError(code)
  if ((code === 'network' || code === 'busy') && session && syncState.authorized) {
    schedule(retryDelay())
  }
}
function schedule(ms: number) {
  if (
    manualSync.value ||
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
export async function setManualSync(manual: boolean) {
  const base = snapshot.value
  if (!base || demo.value || busy.value || inFlight.value || review.value || manual === manualSync.value)
    return
  busy.value = true
  try {
    const { revision, syncedRevision } = base.head
    // A local setting must not make an up-to-date journal look unsynced.
    adopt(
      await repository().reconcile(base, [], {
        manualSync: manual,
        syncedRevision: syncedRevision === revision ? revision + 1 : syncedRevision,
      }),
    )
  } catch {
    inform('同步方式未保存，请重试')
  } finally {
    busy.value = false
    await refresh()
  }
}
export function selectProvider(provider: Provider) {
  if (linked.value || inFlight.value || syncState.stage === 'confirm' || demo.value) return
  release()
  syncState.provider = provider
}

async function driveSession(base: Snapshot, signal: AbortSignal, mode: 'choose' | 'resume' | 'silent') {
  for (let attempt = 0; ; attempt++) {
    const grant = await authorize(googleId.value, signal, mode)
    try {
      const cloud = await openDrive(grant.token, signal)
      ensureOwner(base, cloud.owner, cloud.provider)
      return { cloud, expiresAt: grant.expiresAt, epoch: base.head.epoch }
    } catch (error) {
      if (!native || attempt || !(error instanceof SyncError) || error.code !== 'expired') throw error
      await forgetGoogle()
      mode = 'silent'
    }
  }
}

function activate() {
  operation = undefined
  syncState.authorized = true
  syncState.stage = 'idle'
}

export async function connect(
  login?: S3Login & { remember: boolean; persist: boolean },
  mode: 'manual' | 'saved' | 'automatic' | 'choose' = 'manual',
) {
  const automatic = mode === 'automatic'
  const stored = isS3.value && (automatic || mode === 'saved')
  const resumeSaved = stored && canResumeS3.value
  if (
    demo.value ||
    inFlight.value ||
    busy.value ||
    !snapshot.value ||
    syncState.authorized ||
    session ||
    isS3.value !== (!!login || stored) ||
    (automatic && (manualSync.value || !linked.value || document.hidden || (!native && !isS3.value))) ||
    (stored && (!hasSavedS3.value || (automatic && !resumeSaved)))
  )
    return
  if (!crypto.subtle) {
    showError('insecure')
    return
  }
  if (!navigator.onLine && !(automatic && stored)) {
    if (automatic) return
    showError('network')
    return
  }
  const base = snapshot.value
  const signal = running(
    automatic || stored ? 'restoring' : login ? 'probing' : hasSdk() ? 'authorizing' : 'preparing',
  )
  try {
    let next: Session
    if (login || stored) {
      const savedS3 = stored ? base.head.savedS3 : undefined
      let input: S3Login
      if (login) input = login
      else {
        if (!savedS3 || !base.head.s3Owner) throw new SyncError('s3-vault')
        try {
          input = await openSavedS3(savedS3, base.head.s3Owner)
        } catch {
          throw new SyncError('s3-vault')
        }
      }
      if (signal.aborted) return
      const s3 = await openS3(input.target, input.credentials)
      ensureOwner(base, s3.owner, s3.provider)
      if (!resumeSaved) await s3.probe(signal)
      if (signal.aborted) return
      if (login && !saveTarget(login.remember ? login.target : null))
        inform('无法保存地址偏好，本次仍可同步')
      next = {
        cloud: s3,
        expiresAt: Infinity,
        epoch: base.head.epoch,
        savedS3,
        pendingS3: login?.persist ? input : undefined,
      }
    } else {
      if (!hasSdk()) {
        await prepareGoogle(googleId.value, signal)
        if (signal.aborted) return
        syncState.stage = 'authorizing'
      }
      next = await driveSession(
        base,
        signal,
        automatic ? 'silent' : base.head.linked && mode !== 'choose' ? 'resume' : 'choose',
      )
    }
    if (signal.aborted || demo.value) return
    if (snapshot.value.head.epoch !== base.head.epoch) throw new SyncError('cancelled')
    ensureOwner(snapshot.value, next.cloud.owner, next.cloud.provider)
    session = next
    syncState.savingS3 = !!next.pendingS3
    operation = undefined
    syncState.account = next.cloud.label
    if (Number.isFinite(next.expiresAt))
      expiry = setTimeout(() => showError('expired'), Math.max(0, next.expiresAt - Date.now()))
    if (resumeSaved || (!isS3.value && base.head.linked)) {
      activate()
      await syncNow(automatic)
    } else syncState.stage = 'confirm'
  } catch (error) {
    if (!signal.aborted && syncState.stage === 'authorizing') void forgetGoogle()
    failure(error, signal)
    if (
      automatic &&
      !manualSync.value &&
      !signal.aborted &&
      error instanceof SyncError &&
      (error.code === 'network' || error.code === 'busy')
    ) {
      retryRestore = true
      retry = setTimeout(resume, retryDelay())
    }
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
    if (chosen.savedS3 && chosen.savedS3.iv !== base.head.savedS3?.iv) throw new SyncError('unlinked')
    if (chosen.pendingS3) {
      try {
        chosen.savedS3 = await sealS3(chosen.pendingS3, chosen.cloud.owner)
      } catch {
        if (signal.aborted) return
        operation = undefined
        syncState.stage = 'confirm'
        syncState.message = '本机无法加密保存凭据。请检查站点存储权限，或取消后选择仅本次使用。'
        return
      }
      chosen.pendingS3 = undefined
      if (signal.aborted) return
    }
    await link(repo, base, chosen.cloud.owner, chosen.cloud.provider, chosen.savedS3)
    await refresh()
    if (signal.aborted) return
    activate()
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
export async function syncNow(automatic = false, renewed = false): Promise<void> {
  if (!session || !syncState.authorized || !linked.value || operation || review.value || demo.value)
    return
  if (automatic && (manualSync.value || document.hidden)) return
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
    const result = await exclusive(() => synchronize(repo, cloud, signal, automatic))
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
    if (
      !signal.aborted &&
      native &&
      cloud.provider === 'drive' &&
      !renewed &&
      error instanceof SyncError &&
      error.code === 'expired'
    ) {
      try {
        await forgetGoogle()
        const base = await repo.driver.read()
        if (signal.aborted || !base.head.linked || base.head.epoch !== session?.epoch)
          throw new SyncError('unlinked')
        const next = await driveSession(base, signal, 'silent')
        if (signal.aborted) return
        session = next
        syncState.account = next.cloud.label
        activate()
        return syncNow(automatic, true)
      } catch (renewalError) {
        error = renewalError
      }
    }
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
export async function disconnect(removeSaved = false) {
  if (busy.value || demo.value || (!linked.value && !removeSaved)) return
  if (removeSaved && (!isS3.value || !hasSavedS3.value)) return
  const previous = snapshot.value!.head
  release()
  const repo = repository()
  const signal = running('disconnecting')
  try {
    const base = await repo.driver.read()
    if (signal.aborted) return
    if (
      base.head.epoch !== previous.epoch ||
      base.head.provider !== previous.provider ||
      base.head.savedS3?.iv !== previous.savedS3?.iv
    )
      throw new Conflict(base)
    if (removeSaved) {
      await repo.reconcile(base, [], { linked: false, autoS3: false, savedS3: undefined })
    } else if (base.head.linked) await unlink(repo, base)
    await refresh()
    if (signal.aborted) return
    operation = undefined
    syncState.stage = 'idle'
    syncState.message = removeSaved
      ? '已删除本机 S3 凭据。手记和云端文件均保留。'
      : '已断开，本机手记和云端文件均保留。'
  } catch {
    operation = undefined
    syncState.stage = 'error'
    syncState.message = removeSaved
      ? '凭据删除失败，请重试。'
      : '断开未保存，请重试。当前会话已停止同步。'
  }
}
function resume() {
  if (linked.value && !session && (syncState.stage === 'idle' || retryRestore))
    void connect(undefined, 'automatic')
}
export function startSync() {
  if (started) return
  started = true
  syncState.provider = snapshot.value?.head.provider ?? 'drive'
  watch(manualSync, (manual) => {
    if (manual) {
      clearTimeout(retry)
      retryRestore = false
    } else schedule(400)
  })
  watch(
    [
      demo,
      () => snapshot.value?.head.epoch,
      linked,
      () => snapshot.value?.head.provider,
      () => snapshot.value?.head.savedS3?.iv,
    ],
    ([example, epoch, active, provider, iv], [, previous, wasLinked, , oldIv]) => {
      const selected = provider ?? 'drive'
      if (
        example ||
        epoch !== previous ||
        (isS3.value && iv !== oldIv && !['linking', 'disconnecting'].includes(syncState.stage)) ||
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
    if (!demo.value && next?.head.linked && syncState.stage === 'idle' && !session) resume()
    if (!next || !session || operation || !syncState.authorized) return
    if (review.value && next.head.revision !== review.value.base.head.revision) {
      review.value = null
      syncState.stage = 'idle'
      syncState.message = manualSync.value ? '手记有新修改，请再次同步。' : '手记有新修改，将重新核对。'
    }
    if (dirty.value) schedule(3500)
  })
  window.addEventListener('offline', () => (online.value = false))
  window.addEventListener('online', () => {
    online.value = true
    resume()
    schedule(400)
  })
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) clearTimeout(retry)
    else {
      resume()
      schedule(1000)
    }
  })
  resume()
}
