import { useEffect, useMemo, useRef } from 'react'
import { Color, MeshStandardMaterial, SphereGeometry } from 'three'
import type { BufferGeometry, Mesh } from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { useFrame } from '@react-three/fiber'
import type { SceneMode } from '../../config/environment'
import type { EnvController } from './controller'
import { rng } from './ground'

/*
 * 1–5 puffy clay/felt clouds (PRD §6.3): merged spheres with a flattened base, drifting with
 * the wind. They grow in and shrink out (no transparency), darken for rain and cast shadows.
 */

interface Slot {
  x: number
  y: number
  z: number
  s: number
  phase: number
}
// Slot order = order clouds appear in as cover grows.
const SLOTS: Slot[] = [
  { x: -130, y: 222, z: -90, s: 1, phase: 0 },
  { x: 130, y: 240, z: -130, s: 0.85, phase: 1.7 },
  { x: 0, y: 252, z: -20, s: 0.7, phase: 3.1 },
  { x: -270, y: 205, z: 30, s: 0.78, phase: 4.4 },
  { x: 260, y: 212, z: -40, s: 0.9, phase: 5.2 },
]
const SPAN = 440 // drift wraps over [-SPAN, SPAN]

function cloudGeometry(seed: number): BufferGeometry {
  const r = rng(seed)
  const parts: BufferGeometry[] = []
  const n = 5 + Math.floor(r() * 3)
  for (let i = 0; i < n; i++) {
    const t = n === 1 ? 0 : i / (n - 1) - 0.5
    const rad = 17 + (1 - Math.abs(t) * 1.6) * 14 + r() * 5
    const g = new SphereGeometry(rad, 18, 12)
    g.translate(t * 95 + (r() - 0.5) * 10, (1 - Math.abs(t) * 1.8) * 9 + r() * 6, (r() - 0.5) * 28)
    parts.push(g)
  }
  const merged = mergeGeometries(parts)!
  parts.forEach((p) => p.dispose())
  // Flatten the underside a little, like a pressed clay blob.
  const pos = merged.getAttribute('position')
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i)
    if (y < -6) pos.setY(i, -6 + (y + 6) * 0.35)
  }
  merged.computeVertexNormals()
  return merged
}

const WHITE = new Color('#fbfaf7')
const GREY = new Color('#7f8596')

export function Clouds({ env, mode }: { env: EnvController; mode: SceneMode }) {
  const geos = useMemo(() => [11, 23, 37].map(cloudGeometry), [])
  const mat = useMemo(() => new MeshStandardMaterial({ color: WHITE, roughness: 1, metalness: 0 }), [])
  const refs = useRef<(Mesh | null)[]>([])

  useEffect(
    () => () => {
      geos.forEach((g) => g.dispose())
      mat.dispose()
    },
    [geos, mat],
  )

  useFrame(() => {
    const c = env.ch
    mat.color.copy(WHITE).lerp(GREY, c.cloudDark)
    const drift = env.reducedMotion ? 0 : env.time * (5 + 30 * c.wind)
    const zShift = mode === 'diorama' ? 0 : -20
    SLOTS.forEach((s, i) => {
      const m = refs.current[i]
      if (!m) return
      const presence = Math.min(Math.max(c.clouds - i, 0), 1)
      let x = s.x + drift * (0.8 + 0.25 * Math.sin(s.phase))
      x = ((((x + SPAN) % (2 * SPAN)) + 2 * SPAN) % (2 * SPAN)) - SPAN
      const edge = 1 - smooth(SPAN - 110, SPAN, Math.abs(x))
      const k = backOut(presence) * edge * s.s
      m.visible = k > 0.01
      m.scale.setScalar(Math.max(k, 0.001))
      m.position.set(x, s.y + (env.reducedMotion ? 0 : Math.sin(env.time * 0.35 + s.phase) * 3), s.z + zShift)
    })
  })

  return (
    <group name="clouds">
      {SLOTS.map((s, i) => (
        <mesh
          key={i}
          ref={(m) => {
            refs.current[i] = m
          }}
          geometry={geos[i % geos.length]}
          material={mat}
          rotation={[0, s.phase, 0]}
          castShadow
          visible={false}
        />
      ))}
    </group>
  )
}

function smooth(a: number, b: number, x: number) {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1)
  return t * t * (3 - 2 * t)
}
/** Ease with a small overshoot: clouds "pop" in like a toy. */
function backOut(t: number) {
  const c = 1.4
  return t <= 0 ? 0 : 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2)
}
