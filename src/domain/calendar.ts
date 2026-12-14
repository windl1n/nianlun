const pad = (n: number) => String(n).padStart(2, '0')
export const parseDay = (day: string) => new Date(day + 'T12:00:00')
export const ymd = (d = new Date()) =>
  [d.getFullYear(), pad(d.getMonth() + 1), pad(d.getDate())].join('-')
export const yearN = (day: string) => Number(day.slice(0, 4))
export const monthN = (day: string) => Number(day.slice(5, 7))
export const dayN = (day: string) => Number(day.slice(-2))
export const daysIn = (y: number, m: number) => new Date(y, m, 0).getDate()
export const stamp = (y: number, m: number, day = 1) => ymd(new Date(y, m - 1, day, 12))
export function plus(day: string, distance: number) {
  const d = parseDay(day)
  d.setDate(d.getDate() + distance)
  return ymd(d)
}
export const monday = (day: string) => plus(day, -((parseDay(day).getDay() + 6) % 7))
// Browsing a previous week proposes the same weekday, within the journal's range.
export function dayInWeek(week: string, today: string) {
  const day = plus(week, (parseDay(today).getDay() + 6) % 7)
  return day < '1901-01-01' ? '1901-01-01' : day
}
export const weekDays = (day: string) => Array.from({ length: 7 }, (_, i) => plus(monday(day), i))
export const md = (d: string) => monthN(d) + '月' + dayN(d) + '日'
export const weekd = (d: string) => '周' + '日一二三四五六'[parseDay(d).getDay()]
export const cnMonth = (d: string) => yearN(d) + '年 ' + monthN(d) + '月'
export const labelDate = (d: string, today: string) =>
  d === today ? '今天' : yearN(d) === yearN(today) ? md(d) : d
export const validDate = (s: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(s) && s >= '1901-01-01' && ymd(parseDay(s)) === s
export function normalizeDay(y: number, m: number, d: number, today: string) {
  const target = stamp(y, m, Math.min(d, daysIn(y, m)))
  return target > today ? today : target < '1901-01-01' ? '1901-01-01' : target
}
export function nextOrder(last: number) {
  return Math.max(Date.now(), last + 1)
}
