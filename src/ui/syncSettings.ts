import { ref, shallowRef } from 'vue'
import { validGoogleId } from '../sync/googleId'
import { normalizeTarget, type S3Target } from '../sync/s3'
import { native } from './store'

// Device settings are never part of the portable journal or a synced preference.
const prefix = 'nianlun:' + import.meta.env.BASE_URL + ':'
const googleKey = prefix + 'google-client'
const s3Key = prefix + 's3-location'

function read(key: string) {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
function write(key: string, value: string | null) {
  try {
    if (value) localStorage.setItem(key, value)
    else localStorage.removeItem(key)
    return true
  } catch {
    return false
  }
}

export const defaultGoogleId = import.meta.env.VITE_GOOGLE_CLIENT_ID?.trim() ?? ''
const customId = native ? '' : (read(googleKey) ?? '')
export const googleId = ref(validGoogleId(customId) ? customId : defaultGoogleId)
export function setGoogleId(id: string) {
  if (native || (id && !validGoogleId(id))) throw new Error('请填写有效的 Web 客户端 ID')
  googleId.value = id || defaultGoogleId
  return write(googleKey, id === defaultGoogleId ? null : id)
}

function loadTarget() {
  try {
    return normalizeTarget(JSON.parse(read(s3Key) ?? 'null'))
  } catch {
    return null
  }
}
export const savedTarget = shallowRef(loadTarget())
export function saveTarget(target: S3Target | null) {
  savedTarget.value = target && normalizeTarget(target)
  return write(s3Key, savedTarget.value && JSON.stringify(savedTarget.value))
}
