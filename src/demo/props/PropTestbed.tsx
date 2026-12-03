'use client'

import { useEffect, useMemo, useState } from 'react'
import { BufferGeometry, DoubleSide, Float32BufferAttribute, InstancedMesh, Mesh, MeshStandardMaterial, Object3D, type Material, type Texture } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import propsGlb from '@/src/house/assets/scenery-props.glb'
import { useThree } from '@react-three/fiber'
import { useSceneEnv } from '@/src/house/scene/env/context'
import { BASE, FLOOR_Y, insideIsland, onBase, rng } from '@/src/house/scene/env/ground'
import { createWoodMaterial, setFinish } from '@/src/house/scene/woodMaterial'
import { setWood } from '@/src/house/scene/geometry'
import { bakePaletteColors } from './recolour'
import { CANDIDATES, ROLES, usePropsState, type Candidate, type Role } from './store'
import { SINGLE_ROW_Z, TREE_ROLES } from './frames'

/*
 * Sandbox-only test bed for the picked 3dgarden props (scenery milestone 1). Loads the merged
 * meshopt GLB from src/house/assets (local decoder), bakes each model at the house's 1:50 scale
 * (1 m = 20 mm), and shows either a hand-placed set around the house or a side-by-side lineup.
 */

/** 1 m in the model = 20 mm (house door 42 mm ≈ 2.1 m). */
export const SCALE = 20
const CASTS: Role[] = ['big-tree', 'small-tree', 'bush', 'rock', 'extra']

let merged: Promise<Map<string, Loaded>> | null = null

interface Loaded {
  c: Candidate
  /** Baked at 1:50, standing on y = 0. */
  geometry: BufferGeometry
  original: Material
  map: Texture | null
}

/**
 * Copy with float attributes. The GLB is quantized (normalized int16 positions, dequantized by the
 * node's transform): baking that transform into int attributes would clamp them.
 */
function toFloat(src: BufferGeometry): BufferGeometry {
  const g = new BufferGeometry()
  if (src.index) g.setIndex(Array.from(src.index.array as ArrayLike<number>))
  for (const [name, a] of Object.entries(src.attributes)) {
    const out = new Float32Array(a.count * a.itemSize)
    for (let i = 0; i < a.count; i++) for (let k = 0; k < a.itemSize; k++) out[i * a.itemSize + k] = a.getComponent(i, k)
    g.setAttribute(name, new Float32BufferAttribute(out, a.itemSize))
  }
  return g
}

/**
 * The picked props, from the one meshopt GLB in src/house/assets (made by scripts/props-merge.mjs):
 * one node per model, named by its slug, origin already on the ground. Decoded locally.
 */
function loadMerged(): Promise<Map<string, Loaded>> {
  merged ??= new GLTFLoader()
    .setMeshoptDecoder(MeshoptDecoder)
    .loadAsync(propsGlb)
    .then((gltf) => {
      gltf.scene.updateMatrixWorld(true)
      const out = new Map<string, Loaded>()
      for (const c of ROLES.flatMap((r) => CANDIDATES[r])) {
        const node = gltf.scene.getObjectByName(c.slug) as Mesh | undefined
        if (!node?.isMesh) throw new Error(`scenery-props.glb has no mesh "${c.slug}"`)
        const g = toFloat(node.geometry).applyMatrix4(node.matrixWorld)
        g.scale(SCALE, SCALE, SCALE)
        g.computeBoundingBox()
        const mat = node.material as MeshStandardMaterial
        mat.side = DoubleSide
        out.set(c.slug, { c, geometry: g, original: mat, map: mat.map ?? null })
      }
      return out
    })
  return merged
}

/* ---------- Hand-placed set around the existing island (ground changes come in step 2) ---------- */

type Spot = [x: number, z: number, s?: number]
// Behind and beside the house; the front facade and the path stay clear.
const SPOTS: Record<Role, Spot[]> = {
  'big-tree': [[-238, -118, 1.1], [222, -150, 1.15], [-196, -186], [268, -62, 0.95], [-40, -205, 1.05]],
  'small-tree': [[-282, 22], [152, -200, 0.9], [-262, 128, 0.85], [272, 108], [62, -204, 1.1], [-120, -150, 0.8], [190, -100, 0.9]],
  bush: [[-182, 96], [182, 100, 0.9], [-150, -150, 0.8], [118, -168], [302, 10, 0.85]],
  rock: [[-205, 185, 1.1], [-182, 198, 0.6], [214, 176], [312, 40, 0.8], [-125, -228, 0.9], [-300, -60, 0.7]],
  extra: [[-215, -42], [238, 44, 0.8]],
  grass: [],
  flowers: [],
}
const DOOR_ZONE = (x: number, z: number) => Math.abs(x + 20) < 24 && z > BASE.hz && z < BASE.hz + 140

function scatter(seed: number, count: number, margin: number): Spot[] {
  const r = rng(seed)
  const out: Spot[] = []
  for (let tries = 0; out.length < count && tries < count * 20; tries++) {
    const x = (r() * 2 - 1) * 340
    const z = (r() * 2 - 1) * 250
    if (!insideIsland(x * 1.08, z * 1.08) || onBase(x, z, margin) || DOOR_ZONE(x, z)) continue
    if (SPOTS['big-tree'].some(([tx, tz]) => Math.hypot(tx - x, tz - z) < 22)) continue
    out.push([x, z, 0.8 + r() * 0.45])
  }
  return out
}
SPOTS.grass = scatter(7, 70, 6)
SPOTS.flowers = scatter(11, 36, 10)

/* ---------- Lineups: candidates side by side in front of the house ---------- */

// Front zone of the island: z from the base's front edge (≈ 85) to ≈ 250.
const ROW_Z: Record<Role, number> = { 'big-tree': BASE.hz + 25, 'small-tree': BASE.hz + 62, bush: BASE.hz + 95, rock: BASE.hz + 122, extra: BASE.hz + 122, grass: BASE.hz + 145, flowers: BASE.hz + 162 }

function lineupLayout(items: Loaded[], z: number, gap: number) {
  const widths = items.map((l) => l.geometry.boundingBox!.max.x - l.geometry.boundingBox!.min.x)
  const total = widths.reduce((a, w) => a + w, 0) + gap * (items.length - 1)
  let x = -total / 2
  return items.map((l, i) => {
    const bb = l.geometry.boundingBox!
    const px = x - bb.min.x
    x += widths[i] + gap
    return { l, x: px, z }
  })
}

export function PropTestbed() {
  const { env, detail } = useSceneEnv()
  const invalidate = useThree((s) => s.invalidate)
  const st = usePropsState()
  const [loaded, setLoaded] = useState<Map<string, Loaded>>(new Map())

  // One request: the merged GLB (≈ 66 KB gzip).
  useEffect(() => {
    let alive = true
    loadMerged().then((m) => {
      if (alive) setLoaded(m)
    })
    return () => {
      alive = false
    }
  }, [])

  // Recoloured variants: palette vertex colours + the house's painted-wood material.
  const painted = useMemo(() => {
    const m = new Map<string, { geometry: BufferGeometry; material: MeshStandardMaterial }>()
    if (st.material !== 'recoloured') return m
    loaded.forEach((l, slug) => {
      const g = l.geometry.clone()
      bakePaletteColors(g, l.map)
      setWood(g, { grain: [0, 1, 0], seed: (slug.length * 0.137) % 1 })
      const mat = createWoodMaterial(env.uniforms, detail)
      mat.vertexColors = true
      mat.color.set('#ffffff')
      mat.roughness = 0.85
      mat.side = DoubleSide
      setFinish(mat, 'paint')
      m.set(slug, { geometry: g, material: mat })
    })
    return m
  }, [loaded, st.material, env, detail])
  useEffect(() => () => painted.forEach((p) => (p.geometry.dispose(), p.material.dispose())), [painted])

  const look = (slug: string) => {
    const l = loaded.get(slug)!
    const p = painted.get(slug)
    return p ?? { geometry: l.geometry, material: l.original }
  }
  const scaleOf = (r: Role) => (TREE_ROLES.includes(r) ? st.treeScale : st.groundScale)

  // Instanced set: one InstancedMesh per role.
  const set = useMemo(() => {
    if (!loaded.size || st.lineup !== 'off') return []
    const o = new Object3D()
    return ROLES.map((role) => {
      const spots = SPOTS[role]
      const { geometry, material } = look(st.picks[role])
      const im = new InstancedMesh(geometry, material, spots.length)
      const r = rng(ROLES.indexOf(role) + 3)
      spots.forEach(([x, z, s = 1], i) => {
        o.position.set(x, FLOOR_Y, z)
        o.rotation.set(0, r() * Math.PI * 2, 0)
        o.scale.setScalar(s * scaleOf(role))
        o.updateMatrix()
        im.setMatrixAt(i, o.matrix)
      })
      im.castShadow = CASTS.includes(role)
      im.receiveShadow = true
      im.computeBoundingSphere()
      return im
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, painted, st.lineup, st.picks, st.treeScale, st.groundScale])
  useEffect(() => () => set.forEach((im) => im.dispose()), [set])

  const lineup = useMemo(() => {
    if (!loaded.size || st.lineup === 'off') return []
    const rows = st.lineup === 'all' ? ROLES : [st.lineup]
    return rows.flatMap((role) => {
      const items = CANDIDATES[role].map((c) => loaded.get(c.slug)!)
      const s = scaleOf(role)
      const z = st.lineup === 'all' ? ROW_Z[role] : SINGLE_ROW_Z
      const gap = (role === 'grass' || role === 'flowers' ? 8 : 16) * (st.lineup === 'all' ? 1.8 : 1)
      const xOff = st.lineup === 'all' && role === 'extra' ? 130 : st.lineup === 'all' && role === 'rock' ? -20 : 0
      return lineupLayout(items, z, gap / s).map(({ l, x, z }) => ({ role, slug: l.c.slug, x: x * s + xOff, z, s }))
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, st.lineup, st.treeScale, st.groundScale])

  useEffect(() => invalidate(), [set, lineup, painted, invalidate])

  if (!loaded.size) return null
  return (
    <group name="prop-testbed">
      {set.map((im, i) => (
        <primitive key={`${ROLES[i]}-${im.uuid}`} object={im} />
      ))}
      {lineup.map(({ role, slug, x, z, s }) => {
        const { geometry, material } = look(slug)
        return (
          <mesh key={slug} geometry={geometry} material={material} position={[x, FLOOR_Y, z]} scale={s} castShadow={CASTS.includes(role)} receiveShadow />
        )
      })}
    </group>
  )
}
