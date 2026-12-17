import { computed, reactive, ref, shallowRef, watch } from 'vue'
import { type Key } from '../../domain/model'
import { Conflict, type Head } from '../../storage/repository'
import { sealCredentials } from '../../storage/credentials'
import { syncErrorMessage } from './messages'
import { openSession, type Session, type Connection } from './session'
import {
  SyncError,
  link,
  saveInactive,
  unlink,
  saveReview,
  synchronize,
  ensureOwner,
  binding,
  type Provider,
  type Problem,
  type Review,
} from '../../sync/service'
import {
  adopt,
  busy,
  confirmBox,
  demo,
  inform,
  modal,
  refresh,
  repository,
  snapshot,
  view,
} from '../store'

type Stage = 'idle' | 'restoring' | 'running' | 'done' | 'review' | 'error'
export const syncState = reactive({
  stage: 'idle' as Stage,
  message: '',
  account: '',
  authorized: false,
})
// Browsing or testing the other service must not replace the running session.
export const setup = reactive({
  provider: 's3' as Provider,
  stage: 'idle' as 'idle' | 'probing' | 'testing' | 'confirm' | 'linking' | 'error',
  message: '',
  account: '',
  savingCredentials: false,
  creatingFolder: false,
  saveOnly: false,
})
export const review = shallowRef<Review | null>(null)
export const linked = computed(() => !demo.value && !!snapshot.value?.head.linked)
export const online = ref(navigator.onLine)
export const manualSync = computed(() => !!snapshot.value?.head.manualSync)
export const active = computed(() => (linked.value ? snapshot.value?.head.provider : undefined))
export const firstService = computed(
  () => !linked.value && !snapshot.value?.head.savedS3 && !snapshot.value?.head.savedWebDAV,
)
export const enabled = computed(() => setup.provider === active.value)
export const syncing = computed(() => ['restoring', 'running'].includes(syncState.stage))
export const inFlight = computed(
  () => syncing.value || ['probing', 'testing', 'linking'].includes(setup.stage),
)
export const dirty = computed(
  () => linked.value && snapshot.value?.head.revision !== snapshot.value?.head.syncedRevision,
)
export const isS3 = computed(() => setup.provider === 's3')
export const hasSavedCredentials = computed(
  () => !!snapshot.value && !!binding(snapshot.value.head, setup.provider).saved,
)
export const canResume = computed(() => {
  if (!active.value) return false
  const { saved, auto } = binding(snapshot.value!.head, active.value)
  return !!saved && !!auto
})
const name = (provider: Provider) => (provider === 's3' ? 'S3' : 'WebDAV')
export const providerName = computed(() => name(setup.provider))
export const activeName = computed(() => active.value && name(active.value))
// Keep routine background checks quiet. Only flag sync that needs attention.
export const syncNotice = computed(() => {
  if (!linked.value || inFlight.value) return
  if (review.value) return '同步有冲突，请核对版本'
  if (manualSync.value && syncState.stage === 'idle') return
  if (!syncState.authorized)
    return (dirty.value ? '本机有修改尚未同步，请重新连接 ' : '请重新连接 ') + activeName.value
  if (syncState.stage === 'error') return activeName.value + ' 同步未完成'
})

let session: Session | undefined
let operation: AbortController | undefined
let pending: Session | undefined
let probe: AbortController | undefined
let retry: ReturnType<typeof setTimeout> | undefined
let failures = 0
let started = false
const retryDelay = () => Math.min(120000, 5000 * 2 ** Math.min(5, failures++))

function running(stage: Stage) {
  clearTimeout(retry)
  syncState.stage = stage
  syncState.message = ''
  operation = new AbortController()
  return operation.signal
}
function release() {
  clearTimeout(retry)
  operation?.abort()
  operation = undefined
  session = undefined
  failures = 0
  review.value = null
  Object.assign(syncState, {
    stage: 'idle',
    message: '',
    account: '',
    authorized: false,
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
      'webdav-auth',
      'webdav-folder',
      'webdav-method',
      'webdav-redirect',
    ].includes(code)
  )
    release()
  syncState.stage = 'error'
  syncState.message = syncErrorMessage(code, active.value!, syncState.authorized)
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
    adopt(await repository().reconcile(base, [], { manualSync: manual }))
  } catch {
    inform('同步方式未保存，请重试')
  } finally {
    busy.value = false
    await refresh()
  }
}
export function selectProvider(provider: Provider) {
  if (inFlight.value || setup.stage === 'confirm' || demo.value || review.value) return
  cancelLogin()
  setup.provider = provider
}
export function cancelLogin() {
  probe?.abort()
  probe = undefined
  pending = undefined
  setup.stage = 'idle'
  setup.message = ''
  setup.account = ''
}

function sameConfig(a: Head, b: Head) {
  return (
    a.epoch === b.epoch &&
    a.linked === b.linked &&
    a.provider === b.provider &&
    a.autoS3 === b.autoS3 &&
    a.autoWebDAV === b.autoWebDAV &&
    a.savedS3?.iv === b.savedS3?.iv &&
    a.savedWebDAV?.iv === b.savedWebDAV?.iv
  )
}
function setupError(error: unknown) {
  cancelLogin()
  setup.stage = 'error'
  setup.message =
    error instanceof SyncError
      ? syncErrorMessage(error.code, setup.provider, false)
      : error instanceof Conflict
        ? '本机配置已变化，请重新核对。'
        : '无法保存此配置，请检查本机存储后重试。'
}

export async function connect(input: Connection | 'test' | 'enable') {
  const login = typeof input === 'string' ? undefined : input
  const base = snapshot.value
  const provider = setup.provider
  if (
    !base ||
    demo.value ||
    inFlight.value ||
    busy.value ||
    review.value ||
    pending ||
    (login ? login.provider !== provider : !hasSavedCredentials.value)
  )
    return
  cancelLogin()
  probe = new AbortController()
  const { signal } = probe
  setup.stage = login ? 'probing' : 'testing'
  try {
    if (!crypto.subtle) throw new SyncError('insecure')
    if (!navigator.onLine) throw new SyncError('network')
    // A missed cross-tab deletion must not send an old secret to the server.
    const latest = await repository().driver.read()
    if (signal.aborted) return
    if (!sameConfig(base.head, latest.head)) throw new Conflict(latest)
    const next = await openSession(latest, provider, signal, login, false)
    if (!next || signal.aborted) return
    probe = undefined
    if (input === 'test') {
      setup.stage = 'idle'
      setup.account = next.cloud.label
      setup.message = next.createFolder
        ? '连接成功，可访问上级目录。专用目录尚未创建，未测试写入。'
        : '连接成功，目录可访问。未读写手记，未测试写入。'
      return
    }
    pending = next
    setup.savingCredentials = !!next.pending
    setup.creatingFolder = !!next.createFolder
    setup.saveOnly = !!next.pending && !enabled.value && !firstService.value
    setup.account = next.cloud.label
    setup.stage = 'confirm'
  } catch (error) {
    if (signal.aborted) return
    setupError(error)
    if (error instanceof Conflict) await refresh()
  }
}

function activate(chosen: Session) {
  release()
  session = chosen
  syncState.authorized = true
  syncState.account = chosen.cloud.label
}
export async function confirmAccount() {
  if (
    !pending ||
    setup.stage !== 'confirm' ||
    busy.value ||
    demo.value ||
    inFlight.value ||
    review.value
  )
    return
  const chosen = pending
  const { owner, provider } = chosen.cloud
  const repo = repository()
  setup.stage = 'linking'
  setup.message = ''
  busy.value = true
  try {
    const base = await repo.driver.read()
    if (!sameConfig(chosen.head, base.head)) throw new Conflict(base)
    ensureOwner(base, owner, provider)
    if (chosen.pending) {
      try {
        chosen.saved = await sealCredentials(chosen.pending, owner)
        chosen.pending = undefined
      } catch {
        setup.stage = 'confirm'
        setup.message = '本机无法加密保存凭据。请检查存储权限，或取消后选择仅本次使用。'
        return
      }
    }
    if (setup.saveOnly) {
      const next = await saveInactive(repo, base, provider, { ...chosen.saved!, owner })
      cancelLogin()
      adopt(next)
      inform(providerName.value + ' 凭据已加密保存')
      return
    }
    if (chosen.createFolder) await chosen.createFolder(new AbortController().signal)
    const next = await link(repo, base, owner, provider, chosen.saved)
    cancelLogin()
    adopt(next)
    activate(chosen)
  } catch (error) {
    setupError(error)
    return
  } finally {
    busy.value = false
    await refresh()
  }
  if (session === chosen) await syncNow()
}

async function resumeStored(automatic: boolean) {
  const provider = active.value
  if (
    !provider ||
    !canResume.value ||
    session ||
    busy.value ||
    operation ||
    demo.value ||
    (automatic && (manualSync.value || document.hidden))
  )
    return
  const signal = running('restoring')
  try {
    if (!crypto.subtle) throw new SyncError('insecure')
    const next = await openSession(snapshot.value!, provider, signal, undefined, true)
    if (!next || signal.aborted) return
    activate(next)
    await syncNow(automatic)
  } catch (error) {
    failure(error, signal)
  }
}

async function exclusive<T>(fn: () => Promise<T>) {
  if (!navigator.locks) return fn()
  return navigator.locks.request('nianlun:sync', { ifAvailable: true }, (lock) => {
    if (!lock) throw new SyncError('busy')
    return fn()
  })
}
export async function syncNow(automatic = false): Promise<void> {
  if (!session) return resumeStored(automatic)
  if (!syncState.authorized || !linked.value || operation || review.value || demo.value) return
  if (automatic && (manualSync.value || document.hidden)) return
  if (busy.value || confirmBox.value || modal.value) {
    schedule(3000)
    return
  }
  if (!navigator.onLine) {
    showError('network')
    return
  }
  if (session.head.epoch !== snapshot.value?.head.epoch || session.cloud.provider !== active.value) {
    release()
    return
  }
  if (enabled.value && setup.stage !== 'confirm' && !probe) cancelLogin()
  const signal = running('running'),
    repo = repository(),
    cloud = session.cloud,
    saved = session.saved
  try {
    const result = await exclusive(() => synchronize(repo, cloud, signal, automatic, saved))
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
      inform('已从 ' + activeName.value + ' 更新手记')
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
export async function disconnect(removeSaved = false) {
  if (busy.value || demo.value || setup.stage === 'confirm' || (!enabled.value && !removeSaved)) return
  if (removeSaved && (!hasSavedCredentials.value || inFlight.value)) return
  const provider = setup.provider
  const previous = snapshot.value!.head
  cancelLogin()
  if (enabled.value) release()
  busy.value = true
  try {
    const repo = repository()
    const base = await repo.driver.read()
    if (!sameConfig(previous, base.head)) throw new Conflict(base)
    adopt(await unlink(repo, base, removeSaved ? provider : undefined))
    setup.message = removeSaved
      ? '已删除本机 ' + providerName.value + ' 凭据。手记和云端文件均保留。'
      : '已断开，本机手记和云端文件均保留。'
  } catch (error) {
    setupError(error)
  } finally {
    busy.value = false
    await refresh()
  }
}
function resume() {
  if (syncState.stage === 'idle' && !session) void resumeStored(true)
}
export function startSync() {
  if (started) return
  started = true
  setup.provider = snapshot.value?.head.provider ?? 's3'
  watch(manualSync, (manual) => {
    if (manual) clearTimeout(retry)
    else schedule(400)
  })
  watch(
    [demo, snapshot],
    ([example, next], [, previous]) => {
      if (!next || !previous) return
      const a = previous.head,
        b = next.head
      if (!example && sameConfig(a, b)) return
      cancelLogin()
      if (
        example ||
        a.epoch !== b.epoch ||
        a.linked !== b.linked ||
        (b.linked &&
          b.provider &&
          (a.provider !== b.provider ||
            binding(a, b.provider).saved?.iv !== binding(b, b.provider).saved?.iv ||
            binding(a, b.provider).auto !== binding(b, b.provider).auto))
      ) {
        release()
        setup.provider = b.provider ?? 's3'
      }
    },
    { flush: 'sync' },
  )
  watch(review, (value) => {
    if (value && active.value) {
      cancelLogin()
      setup.provider = active.value
    }
  })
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
