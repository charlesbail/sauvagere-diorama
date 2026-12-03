import type { PaintKey } from './houseConfig'

/** PRD §3.3 palette (starting values, tuned later in the GUI). */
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

export type Finish = 'bare' | 'paint'
export interface SurfaceSpec {
  color: string
  finish: Finish
  roughness: number
}

/** Every material slot of the model. Openings use `paint` keyed by their PaintKey. */
export type Slot = 'walls' | 'tower' | 'pyramid' | 'roof' | 'roofUnder' | 'base' | 'slot' | 'interior'

export interface Look {
  name: LookName
  slots: Record<Slot, SurfaceSpec>
  /** Paint colours of applied pieces and chimneys. */
  paint: Record<PaintKey, string>
  background: string
}

export type LookName = 'plans' | 'natural' | 'plaster'

const bare = (color: string, roughness = 0.8): SurfaceSpec => ({ color, finish: 'bare', roughness })
const paint = (color: string, roughness = 0.88): SurfaceSpec => ({ color, finish: 'paint', roughness })

const PAINT: Record<PaintKey, string> = {
  navy: palette.navy,
  salmon: palette.salmon,
  blue: palette.blue,
  white: palette.white,
}

const common = {
  roofUnder: bare(palette.wood),
  slot: paint(palette.navy),
  interior: paint('#3B3C42', 0.6),
}

/** Each look is plain data: add a new entry to add a preset. */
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
    background: '#E8E4DE',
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
    background: '#E6E2DC',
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
    background: '#E4E6E8',
  },
}
