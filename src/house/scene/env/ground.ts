import { houseConfig } from '../../config/houseConfig'
import { computeLayout } from '../../config/layout'
import type { SceneMode } from '../../config/environment'

/* Shared ground layout: studio floor, diorama island, and where rain can land. */

export const L = computeLayout(houseConfig)
/** Floor / island top (the base plate sits on it). */
export const FLOOR_Y = -L.base.thickness

/** Half extents of the base plate. */
export const BASE = { hx: L.base.width / 2, hz: L.base.depth / 2 }

/** Diorama island outline (x, z), counter-clockwise from above. Low-poly, slightly irregular. */
export const ISLAND: [number, number][] = (() => {
  const n = 22
  const rx = 345
  const rz = 255
  const pts: [number, number][] = []
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2
    // Deterministic wobble (no Math.random: the island is the same on every load).
    const k = 1 + 0.07 * Math.sin(i * 2.3 + 0.7) + 0.045 * Math.sin(i * 5.1 + 2.1)
    pts.push([Math.cos(a) * rx * k, -Math.sin(a) * rz * k])
  }
  return pts
})()

export function insideIsland(x: number, z: number): boolean {
  let inside = false
  for (let i = 0, j = ISLAND.length - 1; i < ISLAND.length; j = i++) {
    const [xi, zi] = ISLAND[i]
    const [xj, zj] = ISLAND[j]
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside
  }
  return inside
}

export function onBase(x: number, z: number, margin = 0) {
  return Math.abs(x) < BASE.hx + margin && Math.abs(z) < BASE.hz + margin
}

/** Under the house or tower (where the roof would catch the rain). */
export function underRoof(x: number, z: number) {
  const { body, tower } = L
  return (x > body.x0 && x < body.x1 && z > body.z0 && z < body.z1) || (x > tower.x0 && x < tower.x1 && z > tower.z0 && z < tower.z1)
}

/** Height of the ground at (x, z), or null where nothing catches a raindrop. */
export function groundAt(x: number, z: number, mode: SceneMode): number | null {
  if (underRoof(x, z)) return null
  if (onBase(x, z)) return 0
  if (mode === 'diorama' && !insideIsland(x, z)) return null
  return FLOOR_Y
}

/** Radius of the volume where rain and snow fall. */
export const PRECIP_RADIUS: Record<SceneMode, number> = { studio: 330, diorama: 390 }

/** Tiny deterministic PRNG (mulberry32), for stable layouts. */
export function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
