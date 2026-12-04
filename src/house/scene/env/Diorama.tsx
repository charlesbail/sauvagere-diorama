import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { Color, CylinderGeometry, Float32BufferAttribute, MathUtils, MeshStandardMaterial } from 'three'
import { BufferGeometry } from 'three'
import type { Group } from 'three'
import { houseConfig } from '../../config/houseConfig'
import { createWoodMaterial, setFinish, type WoodUniforms } from '../woodMaterial'
import { setWood } from '../geometry'
import type { EnvController } from './controller'
import { BASE, FLOOR_Y, L, heightAt, shoreProfile, shoreRadius, useShore, type ShoreParams } from './ground'

/*
 * The diorama (PRD §6.1, plus the new art-direction references): the house sits on a small
 * soft sandy island in a turquoise lagoon, with a stepping-stone path to the front door. The
 * trees, plants and rocks are the 3dgarden props (scenery/Scenery.tsx, placed by config/scenery.ts).
 */

// Front door (arched) → stepping stones towards the front edge.
const DOOR_X = (() => {
  const d = houseConfig.openings.front.find((o) => o.kind === 'archDoor')
  return L.body.x0 + (d ? d.x : 0)
})()
const STONES = [0, 1, 2, 3].map((i) => ({ x: DOOR_X + Math.sin(i * 1.3) * 6, z: BASE.hz + 22 + i * 30, r: 11 - i * 0.6 }))

/*
 * The island ground: a polar mesh around the origin, flat on top and easing down over the
 * beach band into the water (no vertical edge). Vertex colours blend grass → sand → wet sand.
 */
const SEG = 192
const TOP_RINGS = [0.35, 0.7]
const BAND_STEPS = 30
const UNDERWATER = -0.45

function islandGeometry(sh: ShoreParams): BufferGeometry {
  const grass = new Color(sh.grass)
  const sand = new Color(sh.sand)
  const wet = new Color(sh.wetSand)
  const water = FLOOR_Y - sh.height
  const pos: number[] = [0, FLOOR_Y, 0]
  const col: number[] = [grass.r, grass.g, grass.b]
  const c = new Color()
  // Ring list: fractions of the flat top, then beach steps (s = distance inside / band).
  const rings: { top?: number; s?: number }[] = [...TOP_RINGS.map((top) => ({ top })), { top: 1 }]
  for (let k = 1; k <= BAND_STEPS; k++) rings.push({ s: 1 - (k / BAND_STEPS) * (1 - UNDERWATER) })
  for (const ring of rings) {
    const s = ring.s ?? 1
    // Sand → grass up the beach, wet sand at the waterline.
    c.copy(sand).lerp(grass, MathUtils.smoothstep(s, sh.grassFrom, Math.max(sh.grassTo, sh.grassFrom + 0.01)))
    c.lerp(wet, 1 - MathUtils.smoothstep(s, -0.05, 0.12))
    const y = water + sh.height * shoreProfile(s, sh.curve)
    for (let j = 0; j < SEG; j++) {
      const a = (j / SEG) * Math.PI * 2 - Math.PI
      const R = shoreRadius(a)
      const r = ring.top !== undefined ? ring.top * Math.max(R - sh.band, 10) : R - s * sh.band
      pos.push(Math.cos(a) * r, y, Math.sin(a) * r)
      col.push(c.r, c.g, c.b)
    }
  }
  const idx: number[] = []
  for (let j = 0; j < SEG; j++) idx.push(0, 1 + ((j + 1) % SEG), 1 + j)
  for (let k = 0; k < rings.length - 1; k++) {
    const a0 = 1 + k * SEG
    const b0 = a0 + SEG
    for (let j = 0; j < SEG; j++) {
      const j1 = (j + 1) % SEG
      idx.push(a0 + j, a0 + j1, b0 + j, a0 + j1, b0 + j1, b0 + j)
    }
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(pos, 3))
  g.setAttribute('color', new Float32BufferAttribute(col, 3))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}

/* Water: rings outward from under the beach, pale in the shallows, deeper further out. */
const WATER_FAR = 6000

function waterGeometry(sh: ShoreParams): BufferGeometry {
  const shallow = new Color(sh.shallow)
  const lagoon = new Color(sh.lagoon)
  const deep = new Color(sh.deep)
  const w = Math.max(sh.shallowWidth, 10)
  const rings = [-0.4 * sh.band, 0, 0.1 * w, 0.3 * w, 0.6 * w, w, 1.6 * w, 2.7 * w, 5 * w]
  const pos: number[] = []
  const col: number[] = []
  const c = new Color()
  const n = rings.length + 1
  for (let k = 0; k < n; k++) {
    const d = rings[k] ?? WATER_FAR
    if (d < w) c.copy(shallow).lerp(lagoon, MathUtils.smoothstep(d, 0, w))
    else c.copy(lagoon).lerp(deep, MathUtils.smoothstep(d, w, 5 * w))
    for (let j = 0; j < SEG; j++) {
      const a = (j / SEG) * Math.PI * 2 - Math.PI
      const r = k < rings.length ? shoreRadius(a) + d : WATER_FAR
      pos.push(Math.cos(a) * r, FLOOR_Y - sh.height, Math.sin(a) * r)
      col.push(c.r, c.g, c.b)
    }
  }
  const idx: number[] = []
  for (let k = 0; k < n - 1; k++) {
    const a0 = k * SEG
    const b0 = a0 + SEG
    for (let j = 0; j < SEG; j++) {
      const j1 = (j + 1) % SEG
      idx.push(a0 + j, a0 + j1, b0 + j, a0 + j1, b0 + j1, b0 + j)
    }
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(pos, 3))
  g.setAttribute('color', new Float32BufferAttribute(col, 3))
  const normals = new Float32Array(pos.length)
  for (let i = 1; i < normals.length; i += 3) normals[i] = 1
  g.setAttribute('normal', new Float32BufferAttribute(normals, 3))
  g.setIndex(idx)
  return g
}

export function Diorama({ env, detail }: { env: EnvController; detail: 0 | 1 }) {
  const group = useRef<Group>(null)
  const uniforms: WoodUniforms = env.uniforms

  const shore = useShore()
  // Ground and water follow the shore settings (debug panel); cheap to rebuild.
  const ground = useMemo(() => ({ island: islandGeometry(shore), water: waterGeometry(shore) }), [shore])
  useEffect(() => () => (ground.island.dispose(), ground.water.dispose()), [ground])

  const set = useMemo(() => {
    const paint = (color: string, roughness = 0.85) => {
      const m = createWoodMaterial(uniforms, detail)
      m.color.set(color)
      m.roughness = roughness
      setFinish(m, 'paint')
      return m
    }
    // Ground: plain colour (no grain), still wet / snowy with the weather.
    const ground = createWoodMaterial(uniforms, detail)
    ground.vertexColors = true
    ground.roughness = 0.95
    setFinish(ground, 'plastic')
    const water = new MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0 })
    const mats = { ground, water, stone: paint('#efe6d8', 0.9) }
    const geos = { stone: setWood(new CylinderGeometry(1, 1, 1, 9).translate(0, 0.5, 0), { grain: [1, 0, 0] }) }
    return {
      mats,
      geos,
      dispose() {
        Object.values(geos).forEach((g) => g.dispose())
        Object.values(mats).forEach((m) => m.dispose())
      },
    }
  }, [uniforms, detail])

  useEffect(() => () => set.dispose(), [set])

  // Static scenery: compose matrices once (PRD perf; three.js skill "static transforms").
  useLayoutEffect(() => {
    group.current?.traverse((c) => {
      c.updateMatrix()
      c.matrixAutoUpdate = false
    })
  }, [set, ground])

  const { mats, geos } = set
  return (
    <group ref={group} name="diorama">
      <mesh geometry={ground.island} material={mats.ground} receiveShadow castShadow />
      <mesh geometry={ground.water} material={mats.water} receiveShadow />
      {STONES.map((s, i) => (
        <mesh key={i} geometry={geos.stone} material={mats.stone} position={[s.x, heightAt(s.x, s.z) - 0.6, s.z]} scale={[s.r, 2, s.r * 0.8]} receiveShadow />
      ))}
    </group>
  )
}

