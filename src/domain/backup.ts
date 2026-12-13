import { z } from './schema'
import { validDate } from './calendar'
import { Journal } from './journal'
import {
  activitySchema,
  bodySchema,
  categorySchema,
  comboSchema,
  correctionSchema,
  defaults,
  entrySchema,
  idSchema,
  keyOf,
  readStats,
  rowMap,
  versionSchema,
  type Body,
  type Rows,
  type Version,
} from './model'

export const MAX_BYTES = 64 * 1024 * 1024
const exported = z.object({
  application: z.literal('nianlun'),
  format: z.literal(2),
  created: z.string().datetime(),
  rows: z.array(versionSchema),
})
export interface Preview {
  rows: Rows
  source: string
  created: string
  range: string
  entries: number
  activities: number
  categories: number
  combos: number
  total: number
  checked?: boolean
}
export function preview(rows: Rows, source: string, created: string): Preview {
  const db = new Journal(rows)
  const first = db.entries.at(-1)?.date
  const last = db.entries[0]?.date
  return {
    rows,
    source,
    created,
    range: first ? first + ' 至 ' + last : '尚无记录',
    entries: db.entries.length,
    activities: db.activities.length,
    categories: db.categories.length,
    combos: db.combos.length,
    total: db.minutes(db.entries),
  }
}
export function exportFile(rows: Rows, created = new Date().toISOString()) {
  const text = JSON.stringify({ application: 'nianlun', format: 2, created, rows: [...rows.values()] })
  if (new Blob([text]).size > MAX_BYTES) throw new Error('备份超过 64 MB，请先联系维护者扩大导入限制')
  return text
}
function readJSON(text: string): unknown {
  if (new Blob([text]).size > MAX_BYTES) throw new Error('备份超过 64 MB，未导入')
  return JSON.parse(text.replace(/^\uFEFF/, ''))
}

// Detect accidental corruption, including a valid JSON number or note being
// changed in transit. The checksum is public. It does not authenticate a writer.
async function digest(text: string) {
  const data = new TextEncoder().encode(text)
  const hash = await crypto.subtle.digest('SHA-256', data)
  return Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, '0')).join('')
}
export async function protectFile(text: string) {
  // The app emits compact JSON objects. Older format-2 readers ignore this
  // additional field. On insecure development origins retain the old format.
  if (!crypto.subtle) return text
  const result = text.slice(0, -1) + ',"sha256":"' + (await digest(text)) + '"}'
  if (new Blob([result]).size > MAX_BYTES) throw new Error('备份超过 64 MB')
  return result
}
export class IntegrityError extends Error {}
export async function openDocument(text: string): Promise<Preview> {
  const raw = readJSON(text)
  let checked = false
  if (typeof raw === 'object' && raw !== null && 'sha256' in raw) {
    if (!crypto.subtle) throw new IntegrityError('请使用 HTTPS 或本机地址打开年轮，以便校验备份。')
    const { sha256, ...payload } = raw
    if (
      typeof sha256 !== 'string' ||
      !/^[a-f0-9]{64}$/.test(sha256) ||
      (await digest(JSON.stringify(payload))) !== sha256
    )
      throw new IntegrityError('文件校验值不符，请重新导出或选择完整的备份。')
    checked = true
  }
  return { ...parseContents(raw), checked }
}
/** Synchronous decoder for bundled demo data and test fixtures. All files
 * crossing a user or network boundary must go through openDocument. */
export function decodeFile(text: string): Preview {
  return parseContents(readJSON(text))
}
function parseContents(raw: unknown) {
  if ((raw as { format?: number })?.format === 1) {
    const legacy = v1.parse(raw)
    return preview(migrate(legacy.data), '年轮原型 v0.6', legacy.created ?? legacy.data.anchor)
  }
  const file = exported.parse(raw)
  return preview(rowMap(file.rows), '年轮 · 格式 2', file.created)
}

// The prototype exported a materialized list including any sample rows. It did
// not assign IDs to categories, corrections or rounds. Re-importing a file must
// assign the same identifiers on every device.
const legacyName = z.string().trim().min(1).max(80)
const v1 = z.object({
  application: z.literal('nianlun'),
  format: z.literal(1),
  created: z.string().optional(),
  data: z.object({
    ver: z.literal(1),
    demo: z.literal(false),
    anchor: z.string().refine(validDate),
    step: z.number(),
    suppress: z.array(z.never()).length(0),
    prefs: z.object({
      groups: z.boolean().default(false),
      closed: z.array(legacyName),
      stats: z.unknown().optional(),
    }),
    catList: z.array(categorySchema.omit({ kind: true, id: true })).default([]),
    acts: z.array(
      activitySchema.omit({ kind: true, rounds: true, cat: true, total: true }).extend({
        cat: legacyName,
        round: z.number().int().min(1).max(10000),
        total: z.number().int().nonnegative().nullish(),
      }),
    ),
    entries: z.array(
      z.object({
        ...entrySchema.shape,
        kind: z.literal('entry').default('entry'),
        round: z.number().int().min(1),
        monthly: z.boolean().default(false),
        pos: z
          .number()
          .int()
          .nonnegative()
          .nullish()
          .transform((p) => p ?? null),
        eff: z
          .number()
          .nonnegative()
          .nullish()
          .transform((e) => e ?? 1),
      }),
    ),
    corrections: z.array(
      correctionSchema
        .omit({ kind: true, id: true, round: true })
        .extend({ round: z.number().int().min(1), id: idSchema.optional() }),
    ),
    combos: z.array(
      z.object({ id: idSchema, name: legacyName, cats: z.array(legacyName), ids: z.array(idSchema) }),
    ),
  }),
})
function migrate(x: z.infer<typeof v1>['data']): Rows {
  const bodies: Body[] = []
  const catIds = new Map<string, string>()
  const addCategory = (cat: (typeof x.catList)[number]) => {
    if (catIds.has(cat.name)) throw new Error('分类重复')
    // Use an ASCII key, including for names containing separators and emoji.
    const id = 'legacy-cat-' + catIds.size
    catIds.set(cat.name, id)
    bodies.push({ kind: 'category', id, ...cat, order: bodies.length })
  }
  for (const c of x.catList) addCategory(c)
  const catId = (name: string) => {
    const found = catIds.get(name)
    if (!found) throw new Error('缺少分类')
    return found
  }
  const roundId = (i: number) => 'legacy-round-' + i
  for (const { round, ...a } of x.acts) {
    if (!catIds.has(a.cat)) addCategory({ name: a.cat, icon: a.icon, color: a.color })
    bodies.push({
      ...a,
      kind: 'activity',
      order: bodies.length,
      total: a.total ?? null,
      cat: catId(a.cat),
      rounds: Array.from({ length: round }, (_, i) => roundId(i + 1)),
    })
  }
  for (const r of x.entries) bodies.push({ ...r, round: roundId(r.round) })
  x.corrections.forEach((r, i) =>
    bodies.push({ ...r, kind: 'correction', id: r.id ?? 'legacy-fix-' + i, round: roundId(r.round) }),
  )
  for (const c of x.combos)
    bodies.push(
      comboSchema.parse({ ...c, kind: 'combo', order: bodies.length, cats: c.cats.map(catId) }),
    )
  bodies.push({
    ...defaults(),
    step: x.step,
    groups: x.prefs.groups,
    closed: x.prefs.closed.map(catId),
    stats: readStats(x.prefs.stats),
  })
  return initialRows(bodies, 'legacy-v1')
}
export function initialRows(bodies: Body[], actor: string): Rows {
  return rowMap(
    bodies.map((input): Version => {
      const value = bodySchema.parse(input)
      return { key: keyOf(value), clock: { [actor]: 1 }, changedAt: 0, value }
    }),
  )
}
