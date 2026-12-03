import { useSyncExternalStore } from 'react'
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

/*
 * Smooth shoreline: the low-poly outline above, rounded with a closed Catmull-Rom curve and
 * resampled as a radius per angle (the island is star-shaped around the origin), so the
 * height and "inside" tests are one table lookup.
 */
const SHORE_N = 512
const SHORE_R: Float32Array = (() => {
  const n = ISLAND.length
  const curve: [number, number][] = []
  const sub = 16
  for (let i = 0; i < n; i++) {
    const p0 = ISLAND[(i - 1 + n) % n]
    const p1 = ISLAND[i]
    const p2 = ISLAND[(i + 1) % n]
    const p3 = ISLAND[(i + 2) % n]
    for (let k = 0; k < sub; k++) {
      const t = k / sub
      const t2 = t * t
      const t3 = t2 * t
      const f = (a: number, b: number, c: number, d: number) =>
        0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3)
      curve.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])])
    }
  }
  // Polar samples, sorted by angle, then resampled on a uniform angle grid.
  const pol = curve.map(([x, z]) => [Math.atan2(z, x), Math.hypot(x, z)] as const).sort((a, b) => a[0] - b[0])
  const out = new Float32Array(SHORE_N)
  let j = 0
  for (let i = 0; i < SHORE_N; i++) {
    const a = -Math.PI + (i / SHORE_N) * Math.PI * 2
    while (j < pol.length - 1 && pol[j + 1][0] < a) j++
    const [a0, r0] = j === 0 && a < pol[0][0] ? [pol[pol.length - 1][0] - Math.PI * 2, pol[pol.length - 1][1]] : pol[j]
    const [a1, r1] = j + 1 < pol.length && pol[j][0] <= a ? pol[j + 1] : [pol[0][0] + Math.PI * 2, pol[0][1]]
    out[i] = r0 + ((r1 - r0) * (a - a0)) / (a1 - a0 || 1)
  }
  return out
})()

/** Shoreline radius at angle `a` (atan2(z, x)). */
export function shoreRadius(a: number): number {
  const f = ((a + Math.PI) / (Math.PI * 2)) * SHORE_N
  const i = Math.floor(f)
  const t = f - i
  const r0 = SHORE_R[((i % SHORE_N) + SHORE_N) % SHORE_N]
  const r1 = SHORE_R[(((i + 1) % SHORE_N) + SHORE_N) % SHORE_N]
  return r0 + (r1 - r0) * t
}

/** Beach and lagoon look (tunable from the sandbox's debug panel: setShore). */
export interface ShoreParams {
  /** Width of the beach, from the flat top down to the waterline (mm, measured inwards). */
  band: number
  /** Height of the island top above the water (mm). */
  height: number
  /** Beach profile: 1 = straight ramp, 2 = soft ease, higher = flatter top and steeper at the water. */
  curve: number
  /** Sand → grass blend, as fractions of the beach width from the waterline. */
  grassFrom: number
  grassTo: number
  grass: string
  sand: string
  wetSand: string
  shallow: string
  lagoon: string
  deep: string
  /** How far out the shallow tint reaches (mm). */
  shallowWidth: number
}

export const DEFAULT_SHORE: ShoreParams = {
  band: 120,
  height: 16,
  curve: 2,
  grassFrom: 0.3,
  grassTo: 0.75,
  grass: '#8fa883',
  sand: '#e6d3a8',
  wetSand: '#cdb88c',
  shallow: '#a6e6dc',
  lagoon: '#5fcdc9',
  deep: '#3aa9bd',
  shallowWidth: 140,
}

let shore: ShoreParams = DEFAULT_SHORE
const shoreListeners = new Set<() => void>()
export function getShore() {
  return shore
}
export function setShore(patch: Partial<ShoreParams>) {
  const next = { ...shore, ...patch }
  if ((Object.keys(next) as (keyof ShoreParams)[]).every((k) => next[k] === shore[k])) return
  shore = next
  shoreListeners.forEach((l) => l())
}
function subscribeShore(l: () => void) {
  shoreListeners.add(l)
  return () => void shoreListeners.delete(l)
}
/** Re-renders when the shore changes. */
export function useShore() {
  return useSyncExternalStore(subscribeShore, getShore, getShore)
}

/** Water surface around the diorama island. */
export function waterY() {
  return FLOOR_Y - shore.height
}

/** Distance inside the shoreline, measured along the ray from the centre (negative = in the water). */
export function shoreDistance(x: number, z: number): number {
  return shoreRadius(Math.atan2(z, x)) - Math.hypot(x, z)
}

/** Beach profile: 0 at the waterline, 1 on the flat top (s = distance / band). */
export function shoreProfile(s: number, curve = shore.curve): number {
  if (s >= 1) return 1
  // Ease-out: flat where it meets the top, a clear slope where it meets the water, then the
  // same slope continues under the water.
  return s > 0 ? 1 - Math.pow(1 - s, curve) : curve * s
}

/** Diorama ground height at (x, z): flat top, smooth beach down into the water. */
export function islandHeight(x: number, z: number): number {
  return waterY() + shore.height * shoreProfile(shoreDistance(x, z) / shore.band)
}

/** Where props stand: the island ground in diorama mode, the flat floor in the studio. */
export function heightAt(x: number, z: number, mode: SceneMode = 'diorama'): number {
  if (mode === 'studio' || onBase(x, z)) return FLOOR_Y
  return Math.max(islandHeight(x, z), waterY() - 40)
}

export function insideIsland(x: number, z: number): boolean {
  return shoreDistance(x, z) > 0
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
  if (mode === 'diorama') return insideIsland(x, z) ? islandHeight(x, z) : waterY()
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
