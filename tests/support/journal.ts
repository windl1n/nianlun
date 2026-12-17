import { type Entry, type Body, defaults } from '../../src/domain/model'
import { initialRows } from '../../src/domain/backup'

export function entry(id: string, fields: Partial<Entry> = {}): Entry {
  return {
    kind: 'entry',
    id,
    a: 'p',
    round: 'first',
    date: '2026-12-13',
    ord: 1,
    min: 20,
    eff: 1,
    note: '',
    pos: null,
    monthly: false,
    ...fields,
  }
}
export const activities: Body[] = [
  { kind: 'category', id: 'music', name: '音乐', color: 'pine', icon: 'music' },
  { kind: 'category', id: 'anime', name: '动画', color: 'lilac', icon: 'tv-minimal-play' },
  {
    kind: 'activity',
    id: 'p',
    name: '练琴',
    cat: 'music',
    color: 'pine',
    icon: 'piano',
    step: 0,
    unit: '',
    total: null,
    pin: true,
    eff: true,
    status: 'active',
    last: 20,
    rounds: ['first'],
  },
  {
    kind: 'activity',
    id: 't',
    name: '灵能百分百',
    cat: 'anime',
    color: 'lilac',
    icon: 'tv-minimal-play',
    step: 20,
    unit: '集',
    total: 12,
    pin: true,
    eff: false,
    status: 'active',
    last: 20,
    rounds: ['first'],
  },
  { kind: 'combo', id: 'fun', name: '娱乐', cats: ['anime'], ids: ['t'] },
  defaults(),
]
export const fixture = (extra: Body[] = []) => initialRows([...activities, ...extra], 'device')
export { legacy } from './legacy.mjs'
