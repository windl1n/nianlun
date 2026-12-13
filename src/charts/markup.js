import { ico } from '../ui/icons'
import { statFields } from '../domain/model'
export const esc = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (v) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' })[v],
  )
export const aBtn = (act, html, cl = '', label = '', extra = '') =>
  `<button type="button" class="${cl}" data-act="${esc(act)}" ${label ? 'aria-label="' + esc(label) + '"' : ''} ${extra}>${html}</button>`
export const arrow = (act, icon, label, disabled = false) =>
  aBtn(act, ico(icon), 'nl-mini', label, disabled ? 'disabled' : '')
export const chip = (a, sm = false) =>
  `<span class="nl-chip tone-${a.color}${sm ? ' sm' : ''}">${ico(a.icon)}</span>`

export const switcher = (key, items, aria) =>
  `<div class="nl-seg" role="group" aria-label="${aria}">${items.map(([val, txt, act]) => aBtn(act, txt, key === val ? 'on' : '', '', 'aria-pressed="' + (key === val) + '"')).join('')}</div>`

export function statTabs(key, action) {
  return statFields[key][2].map(([value, label]) => [value, label, action + ':' + value])
}
