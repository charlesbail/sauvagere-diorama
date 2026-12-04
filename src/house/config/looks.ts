import type { PaintKey } from './houseConfig'

/** PRD §3.3 palette (starting values; tune in the GUI). */
export const palette = {
  navy: '#2E2F45',
  salmon: '#F4A88A',
  blue: '#4A9BE8',
  cream: '#F2E6D6',
  white: '#FAFAF7',
  wood: '#E3CBA8',
  woodGrain: '#C9A97F',
  teal: '#4E8A92',
  mustard: '#E7B33E',
  sage: '#7E9A7A',
} as const

/** bare = varnished wood, paint = matte paint over wood, plastic = no grain (electronics). */
export type Finish = 'bare' | 'paint' | 'plastic'
export interface SurfaceSpec {
  color: string
  finish: Finish
  roughness: number
}

/** Material slots of the model. Openings and chimneys use `paint`, keyed by PaintKey. */
export type Slot = 'walls' | 'tower' | 'pyramid' | 'roof' | 'roofUnder' | 'base' | 'slot' | 'interior'

export interface WoodParams {
  /** Colour of the darker grain lines, mixed into bare wood. */
  grainColor: string
  /** Grain lines per mm across the board. */
  grainScale: number
  /** How dark the grain lines are on bare wood (0–1). */
  grainContrast: number
  /** How much grain shows through paint (0–1). */
  paintGrain: number
  /** Brush-stroke streaks in the paint (0–1). */
  brush: number
  /** Tone difference between panels / pieces (0–1). */
  variation: number
  /** Surface relief from grain and plies (mm-ish). */
  bump: number
  /** Thickness of one plywood ply on panel edges (mm). */
  plyThickness: number
}

export interface PostParams {
  /** `enabled: false` turns an effect off even where the quality tier would run it. */
  ao: { enabled?: boolean; intensity: number; radius: number; falloff: number }
  /** Tilt-shift sharp half-height in NDC (medium tier) and depth-of-field (high tier). */
  dof: { enabled?: boolean; blur: number; band: number; focusRange: number; bokehScale: number }
  bloom: { enabled?: boolean; intensity: number; threshold: number }
  grade: { temperature: number; tint: number; saturation: number; contrast: number; brightness: number; vignette: number }
  grain: { amount: number; size: number }
}

export interface Look {
  name: LookName
  slots: Record<Slot, SurfaceSpec>
  paint: Record<PaintKey, string>
  background: string
  wood: WoodParams
  post: PostParams
  /** Renderer exposure. */
  exposure: number
}

export type LookName = 'plans' | 'natural' | 'plaster'

const bare = (color: string, roughness = 0.72): SurfaceSpec => ({ color, finish: 'bare', roughness })
const paint = (color: string, roughness = 0.86): SurfaceSpec => ({ color, finish: 'paint', roughness })

const PAINT: Record<PaintKey, string> = {
  navy: palette.navy,
  salmon: palette.salmon,
  blue: palette.blue, // PDF colour; the refs suggest muting to ~#3F7FB8 (tune in the GUI)
  white: palette.white,
}

const common = {
  roofUnder: bare(palette.wood),
  slot: paint(palette.navy),
  interior: { color: '#3B3C42', finish: 'plastic', roughness: 0.55 } as SurfaceSpec,
}

const WOOD: WoodParams = {
  grainColor: palette.woodGrain,
  grainScale: 0.32,
  grainContrast: 0.32,
  paintGrain: 0.1,
  brush: 0.35,
  variation: 0.35,
  bump: 0.25,
  plyThickness: 1.6,
}

// Tuned in the sandbox (debug preset, Dec 2026).
const POST: PostParams = {
  ao: { intensity: 3, radius: 18, falloff: 1 },
  dof: { blur: 0.12, band: 0.5, focusRange: 450, bokehScale: 1.6 },
  bloom: { intensity: 0.39, threshold: 0.9 },
  grade: { temperature: 0.06, tint: 0, saturation: 0.09, contrast: 0.05, brightness: 0, vignette: 0.38 },
  grain: { amount: 0.03, size: 1.1 },
}

/** Each look is plain data: add an entry to add a preset. */
export const looks: Record<LookName, Look> = {
  // DEFAULT, the real finish: cream walls are bare wood; everything else is the same wood, painted.
  plans: {
    name: 'plans',
    slots: {
      ...common,
      walls: bare(palette.cream),
      tower: paint(palette.white),
      pyramid: paint(palette.navy),
      roof: paint(palette.navy),
      base: paint(palette.salmon),
    },
    paint: PAINT,
    background: '#BFCEEB',
    wood: WOOD,
    post: POST,
    exposure: 1,
  },
  // Raw light wood body, painted roof and openings only.
  natural: {
    name: 'natural',
    slots: {
      ...common,
      walls: bare(palette.wood),
      tower: bare(palette.wood),
      pyramid: paint(palette.navy),
      roof: paint(palette.navy),
      base: bare(palette.wood),
    },
    paint: PAINT,
    background: '#E2DDD6',
    wood: { ...WOOD, grainContrast: 0.4 },
    post: POST,
    exposure: 1,
  },
  // Matte white body, coloured roof.
  plaster: {
    name: 'plaster',
    slots: {
      ...common,
      walls: paint(palette.white, 0.95),
      tower: paint(palette.white, 0.95),
      pyramid: paint(palette.navy),
      roof: paint(palette.navy),
      base: paint(palette.white, 0.95),
    },
    paint: PAINT,
    background: '#E3E5E7',
    wood: { ...WOOD, paintGrain: 0.03, brush: 0.15 },
    post: { ...POST, grade: { ...POST.grade, temperature: 0 } },
    exposure: 1,
  },
}

type DeepPartial<T> = { [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K] }
export type LookOverrides = DeepPartial<Omit<Look, 'name'>>

/** Applies tuning overrides (debug GUI, saved presets) on top of a look. */
export function resolveLook(name: LookName, overrides?: LookOverrides): Look {
  return overrides ? (merge(looks[name], overrides) as Look) : looks[name]
}

function merge(a: unknown, b: unknown): unknown {
  if (b === undefined) return a
  if (typeof a !== 'object' || a === null || typeof b !== 'object' || b === null) return b
  const out: Record<string, unknown> = { ...(a as Record<string, unknown>) }
  for (const [k, v] of Object.entries(b)) out[k] = merge(out[k], v)
  return out
}
