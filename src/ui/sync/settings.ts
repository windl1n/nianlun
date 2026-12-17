import { shallowRef } from 'vue'
import { normalizeTarget, type S3Target } from '../../sync/s3'

// Device settings are never part of the portable journal or a synced preference.
const prefix = 'nianlun:' + import.meta.env.BASE_URL + ':'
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
