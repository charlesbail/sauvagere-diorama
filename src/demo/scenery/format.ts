import type { SceneryProp } from '@/src/house/config/scenery'
import manifest from '@/public/sandbox-props/manifest.json'

/*
 * Layout editor (sandbox only): the scenery.ts file format, model catalogue and the A–L × 1–8 grid.
 * No three.js and no React here: used by the page, the editor chunk and the dev API route.
 */

export type { SceneryProp }

/* ---------- Models ---------- */

type Role = keyof typeof manifest.roles
export const MODELS = (Object.keys(manifest.roles) as Role[]).flatMap((role) => manifest.roles[role].map((c) => ({ slug: c.slug, title: c.title, role })))
export const MODEL_ORDER = new Map(MODELS.map((m, i) => [m.slug, i]))
export const roleOf = (slug: string): Role => MODELS.find((m) => m.slug === slug)?.role ?? 'extra'
export const TREE_ROLES: Role[] = ['big-tree', 'small-tree']
/** Scale given to a newly placed prop: the picked tree / ground multipliers (manifest.picked). */
export const defaultScale = (slug: string) => (TREE_ROLES.includes(roleOf(slug)) ? 1.55 : 1.45)

/* ---------- Grid: A–L left → right, 1–8 front → back ---------- */

export const CELL = 64
export const COLS = 'ABCDEFGHIJKL'
export const ROWS = 8
export const GRID = { x0: (-COLS.length * CELL) / 2, x1: (COLS.length * CELL) / 2, z0: (-ROWS * CELL) / 2, z1: (ROWS * CELL) / 2 }

/** "C2", or "—" outside the grid. */
export function cellOf(x: number, z: number): string {
  const c = Math.floor((x - GRID.x0) / CELL)
  const r = Math.floor((GRID.z1 - z) / CELL)
  if (c < 0 || c >= COLS.length || r < 0 || r >= ROWS) return '—'
  return `${COLS[c]}${r + 1}`
}

/** Centre of a cell ("c2" works too), or null. */
export function cellCentre(cell: string): { x: number; z: number } | null {
  const m = /^\s*([a-l])\s*([1-8])\s*$/i.exec(cell)
  if (!m) return null
  const c = COLS.indexOf(m[1].toUpperCase())
  const r = Number(m[2]) - 1
  return { x: GRID.x0 + (c + 0.5) * CELL, z: GRID.z1 - (r + 0.5) * CELL }
}

/* ---------- File format ---------- */

const r1 = (v: number) => Math.round(v * 10) / 10
const r2 = (v: number) => Math.round(v * 100) / 100

export function normalise(p: SceneryProp): SceneryProp {
  const rot = r1(((p.rot % 360) + 360) % 360)
  return { id: p.id, model: p.model, x: r1(p.x), z: r1(p.z), rot: rot === 360 ? 0 : rot, scale: r2(p.scale) }
}

/** Stable order: by model (catalogue order), then id (natural order). */
export function sortLayout(list: SceneryProp[]): SceneryProp[] {
  return [...list].sort(
    (a, b) => (MODEL_ORDER.get(a.model) ?? 99) - (MODEL_ORDER.get(b.model) ?? 99) || a.id.localeCompare(b.id, 'en', { numeric: true }),
  )
}

const HEADER_END = 'export const scenery: SceneryProp[] = ['

/** Full scenery.ts text: the header (doc + interface) kept from the current file, one prop per line. */
export function serialise(list: SceneryProp[], currentText: string): string {
  const i = currentText.indexOf(HEADER_END)
  if (i < 0) throw new Error(`scenery.ts: "${HEADER_END}" not found`)
  const head = currentText.slice(0, i + HEADER_END.length)
  const lines = sortLayout(list.map(normalise)).map(
    (p) => `  { id: '${p.id}', model: '${p.model}', x: ${p.x}, z: ${p.z}, rot: ${p.rot}, scale: ${p.scale} },`,
  )
  return `${head}${lines.length ? `\n${lines.join('\n')}\n` : ''}]\n`
}

const LINE = /\{\s*id:\s*['"]([\w.-]+)['"],\s*model:\s*['"]([\w.-]+)['"],\s*x:\s*(-?[\d.]+),\s*z:\s*(-?[\d.]+),\s*rot:\s*(-?[\d.]+),\s*scale:\s*([\d.]+)\s*\}/g

/** Reads the props back from scenery.ts text (the format written by serialise). */
export function parse(text: string): SceneryProp[] {
  const i = text.indexOf(HEADER_END)
  if (i < 0) throw new Error(`scenery.ts: "${HEADER_END}" not found`)
  const body = text.slice(i + HEADER_END.length, text.lastIndexOf(']'))
  const out: SceneryProp[] = []
  for (const m of body.matchAll(LINE)) out.push({ id: m[1], model: m[2], x: +m[3], z: +m[4], rot: +m[5], scale: +m[6] })
  return out
}

/** Checks a layout sent to the API route. */
export function validate(v: unknown): SceneryProp[] {
  if (!Array.isArray(v)) throw new Error('layout must be an array')
  const ids = new Set<string>()
  return v.map((p, i) => {
    const o = p as Record<string, unknown>
    if (typeof o.id !== 'string' || !/^[\w.-]+$/.test(o.id)) throw new Error(`#${i}: bad id`)
    if (ids.has(o.id)) throw new Error(`#${i}: duplicate id ${o.id}`)
    ids.add(o.id)
    if (typeof o.model !== 'string' || !MODEL_ORDER.has(o.model)) throw new Error(`#${i}: unknown model ${String(o.model)}`)
    for (const k of ['x', 'z', 'rot', 'scale'] as const) if (typeof o[k] !== 'number' || !Number.isFinite(o[k])) throw new Error(`#${i}: bad ${k}`)
    if ((o.scale as number) <= 0) throw new Error(`#${i}: scale must be > 0`)
    return normalise(o as unknown as SceneryProp)
  })
}

/** Next free id for a model: "pine-05_7". */
export function nextId(model: string, list: SceneryProp[]): string {
  let n = 1
  const used = new Set(list.map((p) => p.id))
  while (used.has(`${model}_${n}`)) n++
  return `${model}_${n}`
}
