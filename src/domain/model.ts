import { z } from './schema'
import { validDate } from './calendar'

export const steps = [1, 5, 10, 15, 20, 25, 30, 45, 60] as const
export const themes = ['mist', 'clay', 'forest'] as const
export type Theme = (typeof themes)[number]
export const tones = ['pine', 'ochre', 'lilac', 'blue', 'rose', 'bronze'] as const
export const shapes = [
  'piano',
  'book-open',
  'tv-minimal-play',
  'feather',
  'gamepad-2',
  'guitar',
  'footprints',
  'coffee',
  'languages',
  'sprout',
  'dumbbell',
  'palette',
  'headphones',
  'camera',
  'laptop',
  'music',
] as const
export const statFields = {
  mode: [
    'year',
    '默认视图',
    [
      ['month', '月轮'],
      ['stack', '十二月轮'],
      ['year', '年轮'],
      ['years', '历年'],
    ],
  ],
  weighted: [
    false,
    '时长统计',
    [
      [false, '记录时长'],
      [true, '有效时长'],
    ],
  ],
  scale: [
    'wave',
    '月轮样式',
    [
      ['wave', '波形'],
      ['steps', '音阶'],
      ['growth', '生长纹'],
      ['clock', '24 小时'],
    ],
  ],
  stackReverse: [
    false,
    '十二月轮顺序',
    [
      [false, '1 月在内圈'],
      [true, '1 月在外圈'],
    ],
  ],
  yearScale: [
    'petals',
    '年轮样式',
    [
      ['petals', '按月'],
      ['weeks', '按周'],
      ['clock', '整月比例'],
    ],
  ],
  skyUnit: [
    'months',
    '历年单位',
    [
      ['months', '月星轨'],
      ['days', '逐日'],
    ],
  ],
  skyStyle: [
    'trail',
    '星轨样式',
    [
      ['heat', '热度'],
      ['trail', '累积'],
    ],
  ],
  trueSpan: [
    false,
    '累积刻度',
    [
      [false, '自适应'],
      [true, '实际时间占比'],
    ],
  ],
  skyZoom: [
    true,
    '逐日累积范围',
    [
      [true, '放大当月'],
      [false, '全年总览'],
    ],
  ],
} as const
export type StatKey = keyof typeof statFields
export type Stats = { -readonly [K in StatKey]: (typeof statFields)[K][2][number][0] }
export function readStats(saved: unknown = {}): Stats {
  const source = (saved ?? {}) as Record<string, unknown>
  return Object.fromEntries(
    Object.entries(statFields).map(([key, [fallback, , choices]]) => [
      key,
      choices.some((choice) => choice[0] === source[key]) ? source[key] : fallback,
    ]),
  ) as Stats
}

export function uid() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) =>
    n.toString(16).padStart(2, '0'),
  ).join('')
}
export const idSchema = z
  .string()
  .regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,99}$/)
  .refine((s) => !Object.hasOwn(Object.prototype, s) && s !== 'prototype')
const idList = z.array(idSchema).refine((xs) => new Set(xs).size === xs.length)
const name = z.string().trim().min(1).max(80)
const step = z
  .number()
  .int()
  .refine((x) => steps.some((v) => v === x))
const day = z.string().refine(validDate)
const natural = z
  .number()
  .int()
  .nonnegative()
  .max(Number.MAX_SAFE_INTEGER - 1)
const style = { icon: z.enum(shapes), color: z.enum(tones) }
const item = { id: idSchema, name, ...style, order: natural.optional() }
export const categorySchema = z.object({ kind: z.literal('category'), ...item })
export const activitySchema = z.object({
  kind: z.literal('activity'),
  ...item,
  cat: idSchema,
  eff: z.boolean(),
  pin: z.boolean(),
  pinOrder: natural.optional(),
  step: z.union([step, z.literal(0)]),
  unit: z.string().max(20),
  total: natural.nullable(),
  status: z.enum(['active', 'pause', 'done']),
  rounds: idList.refine((ids) => ids.length > 0 && ids.length <= 10000),
  last: z.number().int().min(0).max(1440),
})
const event = { id: idSchema, a: idSchema, round: idSchema, ord: natural }
export const entrySchema = z
  .object({
    kind: z.literal('entry'),
    ...event,
    date: z.string(),
    monthly: z.boolean(),
    min: z.number().int().positive(),
    eff: z.number().nonnegative().max(1000),
    pos: natural.nullable(),
    note: z.string().max(2000),
  })
  .refine((r) =>
    r.monthly
      ? validDate(r.date + '-01') && r.min <= 44640 && r.pos === null
      : validDate(r.date) && r.min <= 1440,
  )
export const correctionSchema = z.object({
  kind: z.literal('correction'),
  ...event,
  date: day,
  pos: natural,
})
export const comboSchema = z
  .object({
    kind: z.literal('combo'),
    id: idSchema,
    name,
    cats: idList,
    ids: idList,
    order: natural.optional(),
  })
  .refine((c) => c.cats.length + c.ids.length > 0)
export const preferencesSchema = z.object({
  kind: z.literal('preferences'),
  id: z.literal('local'),
  step,
  groups: z.boolean(),
  closed: idList,
  stats: z.unknown().transform(readStats),
  // Keep older format-2 rows unchanged until a preference is explicitly saved.
  theme: z.enum(themes).optional().catch(undefined),
  activityTab: z.enum(['active', 'all']).optional().catch(undefined),
})
export const bodySchema = z.discriminatedUnion('kind', [
  categorySchema,
  activitySchema,
  entrySchema,
  correctionSchema,
  comboSchema,
  preferencesSchema,
])
export type Category = z.infer<typeof categorySchema>
export type Activity = z.infer<typeof activitySchema>
export type Entry = z.infer<typeof entrySchema>
export type Correction = z.infer<typeof correctionSchema>
export type Combo = z.infer<typeof comboSchema>
export type Scope = Pick<Combo, 'cats' | 'ids'>
export type Preferences = z.infer<typeof preferencesSchema>
export type Body = z.infer<typeof bodySchema>
export type Key = `${Body['kind']}/${string}`
export const keyOf = (item: Pick<Body, 'id' | 'kind'>): Key => `${item.kind}/${item.id}`
export const currentRound = (a: Activity) => a.rounds[a.rounds.length - 1]
export const defaults = (): Preferences => ({
  kind: 'preferences',
  id: 'local',
  step: 10,
  groups: false,
  closed: [],
  stats: readStats(),
})
export const versionSchema = z
  .object({
    key: z.custom<Key>(
      (s) =>
        typeof s === 'string' &&
        /^(activity|entry|category|combo|preferences|correction)\/[\w-]+$/.test(s) &&
        idSchema.safeParse(s.split('/')[1]).success,
    ),
    clock: z.record(idSchema, z.number().int().positive()).refine((c) => Object.keys(c).length > 0),
    changedAt: natural,
    value: bodySchema.nullable(),
  })
  .refine((r) => !r.value || keyOf(r.value) === r.key)
export type Version = z.infer<typeof versionSchema>
export type Rows = Map<Key, Version>
export const rowMap = (versions: Version[]): Rows => {
  const rows = new Map(versions.map((v) => [v.key, v]))
  if (rows.size !== versions.length) throw new Error('存在重复标识，无法导入')
  return rows
}
