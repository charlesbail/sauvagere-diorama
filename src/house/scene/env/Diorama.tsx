import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import {
  Color,
  ConeGeometry,
  CylinderGeometry,
  DodecahedronGeometry,
  DoubleSide,
  Float32BufferAttribute,
  IcosahedronGeometry,
  InstancedMesh,
  MathUtils,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  SphereGeometry,
} from 'three'
import { BufferGeometry } from 'three'
import type { Group, IUniform } from 'three'
import { useFrame } from '@react-three/fiber'
import { houseConfig } from '../../config/houseConfig'
import { palette } from '../../config/looks'
import { createWoodMaterial, setFinish, type WoodUniforms } from '../woodMaterial'
import { setWood } from '../geometry'
import type { EnvController } from './controller'
import { BASE, FLOOR_Y, L, heightAt, insideIsland, onBase, rng, shoreProfile, shoreRadius, useShore, type ShoreParams } from './ground'

/*
 * Diorama mode (PRD §6.1, plus the new art-direction references): the house sits on a small
 * soft sandy island in a turquoise lagoon, with a few simple props in the same
 * painted-wood language as the house: low-poly cone and lollipop trees, rocks, a stepping-stone
 * path, flowers, and short instanced grass that sways with the wind.
 */

/** Grass blades and flowers per quality tier. */
export interface DioramaBudget {
  grass: number
  flowers: number
}

type Tree = { kind: 'cone' | 'lolly'; x: number; z: number; s: number; color: keyof typeof TREE_COLORS }
const TREE_COLORS = { sage: palette.sage, teal: palette.teal, mustard: palette.mustard, moss: '#5f7d63' } as const

// Behind and beside the house, so the front facade stays clear from the usual shots.
const TREES: Tree[] = [
  { kind: 'cone', x: -238, z: -118, s: 1.15, color: 'teal' },
  { kind: 'lolly', x: -196, z: -178, s: 1, color: 'mustard' },
  { kind: 'cone', x: -280, z: 18, s: 0.9, color: 'sage' },
  { kind: 'cone', x: 222, z: -150, s: 1.3, color: 'moss' },
  { kind: 'lolly', x: 268, z: -62, s: 0.95, color: 'sage' },
  { kind: 'cone', x: 152, z: -196, s: 0.85, color: 'mustard' },
  { kind: 'lolly', x: -262, z: 128, s: 0.75, color: 'teal' },
  { kind: 'cone', x: 270, z: 112, s: 0.8, color: 'teal' },
  { kind: 'cone', x: -40, z: -205, s: 0.95, color: 'sage' },
  { kind: 'lolly', x: 60, z: -200, s: 0.8, color: 'mustard' },
]
const ROCKS = [
  { x: -205, z: 185, s: 12 },
  { x: -186, z: 196, s: 7 },
  { x: 214, z: 176, s: 10 },
  { x: 305, z: 18, s: 8 },
  { x: -120, z: -222, s: 9 },
]
const BUSHES = [
  { x: -172, z: 100, s: 13, color: 'moss' as const },
  { x: -186, z: 82, s: 9, color: 'sage' as const },
  { x: 175, z: 98, s: 11, color: 'sage' as const },
]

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

/** Instanced grass with a wind sway in the vertex shader (lit like the ground). */
function grassMaterial(env: EnvController) {
  const m = new MeshStandardMaterial({ vertexColors: true, roughness: 1, side: DoubleSide })
  const uni = { uTime: { value: 0 } as IUniform<number>, uWindAmt: { value: 0 } as IUniform<number>, uSnow: env.uniforms.uSnow }
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uni)
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform float uTime;\nuniform float uWindAmt;\nuniform float uSnow;\nvarying float vTip;',
      )
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `#include <begin_vertex>
        vTip = position.y;
        vec3 iw = instanceMatrix[3].xyz;
        float sway = sin(uTime * 1.9 + iw.x * 0.045 + iw.z * 0.03) * 0.6 + sin(uTime * 3.7 + iw.z * 0.09) * 0.25;
        transformed.x += (uWindAmt * 0.55 + sway * (0.15 + uWindAmt)) * position.y * position.y;`,
      )
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uSnow;\nvarying float vTip;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.9, 0.93, 0.97), uSnow * smoothstep(0.2, 0.9, vTip));')
  }
  m.customProgramCacheKey = () => 'grass'
  return { m, uni }
}

function bladeGeometry(): BufferGeometry {
  // Tapered blade, 1 unit tall; normals point up so blades shade like the ground.
  const g = new PlaneGeometry(1, 1, 1, 2)
  g.translate(0, 0.5, 0)
  const pos = g.getAttribute('position')
  const colors: number[] = []
  const base = new Color('#7d9873')
  const tip = new Color('#bccd9f')
  const c = new Color()
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i)
    pos.setX(i, pos.getX(i) * (1 - y * 0.85))
    c.copy(base).lerp(tip, y)
    colors.push(c.r, c.g, c.b)
  }
  g.setAttribute('color', new Float32BufferAttribute(colors, 3))
  const normals = new Float32Array(pos.count * 3)
  for (let i = 0; i < pos.count; i++) normals[i * 3 + 1] = 1
  g.setAttribute('normal', new Float32BufferAttribute(normals, 3))
  return g
}

/** Keeps props out of the house, the path and the trees. */
function freeSpot(x: number, z: number, margin: number) {
  if (!insideIsland(x * 1.06, z * 1.06)) return false
  if (onBase(x, z, margin)) return false
  if (Math.abs(x - DOOR_X) < 16 && z > BASE.hz && z < BASE.hz + 130) return false
  return !TREES.some((t) => Math.hypot(t.x - x, t.z - z) < 6 * t.s)
}

export function Diorama({ env, detail, budget, props = true }: { env: EnvController; detail: 0 | 1; budget: DioramaBudget; props?: boolean }) {
  const group = useRef<Group>(null)
  const uniforms: WoodUniforms = env.uniforms

  const shore = useShore()
  // Ground and water follow the shore settings (debug panel); cheap to rebuild.
  const ground = useMemo(() => ({ island: islandGeometry(shore), water: waterGeometry(shore) }), [shore])
  useEffect(() => () => (ground.island.dispose(), ground.water.dispose()), [ground])
  // Grass and flowers only move when the ground's shape changes, not its colours.
  const shapeKey = `${shore.band}|${shore.height}|${shore.curve}`

  const set = useMemo(() => {
    const paint = (color: string, roughness = 0.85) => {
      const m = createWoodMaterial(uniforms, detail)
      m.color.set(color)
      m.roughness = roughness
      setFinish(m, 'paint')
      return m
    }
    const bare = (color: string) => {
      const m = createWoodMaterial(uniforms, detail)
      m.color.set(color)
      m.roughness = 0.75
      setFinish(m, 'bare')
      return m
    }
    // Ground: plain colour (no grain), still wet / snowy with the weather.
    const ground = createWoodMaterial(uniforms, detail)
    ground.vertexColors = true
    ground.roughness = 0.95
    setFinish(ground, 'plastic')
    const water = new MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0 })
    const mats = {
      ground,
      water,
      trunk: bare('#c9a27a'),
      rock: paint('#b9b1a5', 0.9),
      stone: paint('#efe6d8', 0.9),
      tree: Object.fromEntries(Object.entries(TREE_COLORS).map(([k, v]) => [k, paint(v)])) as Record<keyof typeof TREE_COLORS, MeshStandardMaterial>,
    }
    const geos = {
      cone: setWood(new ConeGeometry(1, 1, 7, 1).translate(0, 0.5, 0), { grain: [0, 1, 0] }),
      lolly: setWood(new IcosahedronGeometry(1, 2), { grain: [0, 1, 0] }),
      trunk: setWood(new CylinderGeometry(1, 1.15, 1, 7).translate(0, 0.5, 0), { grain: [0, 1, 0] }),
      rock: setWood(new DodecahedronGeometry(1, 0), { grain: [1, 0, 0] }),
      stone: setWood(new CylinderGeometry(1, 1, 1, 9).translate(0, 0.5, 0), { grain: [1, 0, 0] }),
      bush: setWood(new SphereGeometry(1, 12, 9), { grain: [0, 1, 0] }),
      blade: bladeGeometry(),
      flower: new IcosahedronGeometry(1.6, 0),
    }
    const grass = grassMaterial(env)
    const flowerMat = new MeshStandardMaterial({ roughness: 0.8 })

    // Grass and flowers, scattered deterministically.
    const r = rng(42)
    const grassMesh = new InstancedMesh(geos.blade, grass.m, Math.max(budget.grass, 1))
    const flowerMesh = new InstancedMesh(geos.flower, flowerMat, Math.max(budget.flowers, 1))
    const o = new Object3D()
    let n = 0
    // Tufts of 5–9 blades: reads as simple clumps rather than a carpet of stubble.
    for (let tries = 0; n < budget.grass && tries < budget.grass; tries++) {
      const cx = (r() * 2 - 1) * 360
      const cz = (r() * 2 - 1) * 270
      if (!freeSpot(cx, cz, 4)) continue
      const k = 5 + Math.floor(r() * 5)
      for (let j = 0; j < k && n < budget.grass; j++) {
        const a = r() * Math.PI * 2
        const d = r() * 5
        const gx = cx + Math.cos(a) * d
        const gz = cz + Math.sin(a) * d
        o.position.set(gx, heightAt(gx, gz), gz)
        o.rotation.set((r() - 0.5) * 0.5, r() * Math.PI, (r() - 0.5) * 0.5)
        o.scale.set(2.2 + r(), 4 + r() * 5, 1)
        o.updateMatrix()
        grassMesh.setMatrixAt(n++, o.matrix)
      }
    }
    grassMesh.count = n
    const fc = [new Color(palette.salmon), new Color(palette.white), new Color(palette.mustard), new Color('#d98fb0')]
    let f = 0
    for (let tries = 0; f < budget.flowers && tries < budget.flowers * 10; tries++) {
      const x = (r() * 2 - 1) * 340
      const z = (r() * 2 - 1) * 250
      if (!freeSpot(x, z, 10)) continue
      o.position.set(x, heightAt(x, z) + 5 + r() * 4, z)
      o.rotation.set(r(), r(), r())
      o.scale.setScalar(0.8 + r() * 0.6)
      o.updateMatrix()
      flowerMesh.setMatrixAt(f, o.matrix)
      flowerMesh.setColorAt(f++, fc[Math.floor(r() * fc.length)])
    }
    flowerMesh.count = f
    grassMesh.receiveShadow = true
    flowerMesh.castShadow = true

    const all = [...Object.values(geos)]
    const allMats = [mats.ground, mats.water, mats.trunk, mats.rock, mats.stone, ...Object.values(mats.tree), grass.m, flowerMat]
    return {
      mats,
      geos,
      grassMesh,
      flowerMesh,
      grassUni: grass.uni,
      dispose() {
        all.forEach((g) => g.dispose())
        allMats.forEach((m) => m.dispose())
        grassMesh.dispose()
        flowerMesh.dispose()
      },
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uniforms, detail, env, budget.grass, budget.flowers, shapeKey])

  useEffect(() => () => set.dispose(), [set])

  // Static scenery: compose matrices once (PRD perf; three.js skill "static transforms").
  useLayoutEffect(() => {
    group.current?.traverse((c) => {
      c.updateMatrix()
      c.matrixAutoUpdate = false
    })
  }, [set, props, ground])

  useFrame(() => {
    set.grassUni.uTime.value = env.reducedMotion ? 0 : env.time
    set.grassUni.uWindAmt.value = env.reducedMotion ? 0 : env.ch.wind
  })

  const { mats, geos } = set
  return (
    <group ref={group} name="diorama">
      <mesh geometry={ground.island} material={mats.ground} receiveShadow castShadow />
      <mesh geometry={ground.water} material={mats.water} receiveShadow />
      {props && TREES.map((t, i) => {
        const h = t.kind === 'cone' ? 62 * t.s : 26 * t.s
        return (
          <group key={i} position={[t.x, heightAt(t.x, t.z), t.z]} rotation={[0, i * 1.7, 0]}>
            <mesh geometry={geos.trunk} material={mats.trunk} scale={[3 * t.s, t.kind === 'cone' ? 9 * t.s : h, 3 * t.s]} castShadow receiveShadow />
            {t.kind === 'cone' ? (
              <mesh geometry={geos.cone} material={mats.tree[t.color]} position={[0, 7 * t.s, 0]} scale={[19 * t.s, h, 19 * t.s]} castShadow receiveShadow />
            ) : (
              <mesh geometry={geos.lolly} material={mats.tree[t.color]} position={[0, h + 15 * t.s, 0]} scale={18 * t.s} castShadow receiveShadow />
            )}
          </group>
        )
      })}
      {props && ROCKS.map((k, i) => (
        <mesh key={i} geometry={geos.rock} material={mats.rock} position={[k.x, heightAt(k.x, k.z) + k.s * 0.35, k.z]} rotation={[i, i * 2.1, 0]} scale={[k.s, k.s * 0.7, k.s]} castShadow receiveShadow />
      ))}
      {props && BUSHES.map((b, i) => (
        <mesh key={i} geometry={geos.bush} material={mats.tree[b.color]} position={[b.x, heightAt(b.x, b.z) + b.s * 0.55, b.z]} scale={[b.s, b.s * 0.8, b.s]} castShadow receiveShadow />
      ))}
      {STONES.map((s, i) => (
        <mesh key={i} geometry={geos.stone} material={mats.stone} position={[s.x, heightAt(s.x, s.z) - 0.6, s.z]} scale={[s.r, 2, s.r * 0.8]} receiveShadow />
      ))}
      {props && budget.grass > 0 && <primitive object={set.grassMesh} />}
      {props && budget.flowers > 0 && <primitive object={set.flowerMesh} />}
    </group>
  )
}

