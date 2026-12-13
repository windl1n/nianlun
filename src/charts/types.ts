import type { Entry } from '../domain/model'
import type { binsFor, partsFor } from '../domain/period'

export type Bin = ReturnType<typeof binsFor>[number] & { end?: string }
export type Orbit = {
  year: number
  entries: Entry[]
  months: Bin[]
  raw: number
  value: number
  peak?: Bin
}
export type RingData = {
  list: Entry[]
  year: number
  m: number
  month: boolean
  prefix: string
  eff: boolean
  periodSum: number
  rawSum: number
  nDays: number
  outer: number
  inner: number
  full: number
  byCat: ReturnType<typeof partsFor>
  bins: Bin[]
  top: number
  bucket: Bin
  peak: Bin
  growth: boolean
  texture: boolean
  style: string
  weekly: boolean
  unit: number
  years: boolean
  skyMonths: boolean
  orbits: Orbit[]
  trail: boolean
  zoom: boolean
  spanLimit: number
  realTime: boolean
  skyDays: number
}
