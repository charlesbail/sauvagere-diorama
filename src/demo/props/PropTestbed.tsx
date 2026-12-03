'use client'

import { useEffect, useLayoutEffect, useMemo, useState } from 'react'
import { DoubleSide, InstancedMesh, MathUtils, MeshStandardMaterial, Object3D, type BufferGeometry, type Material } from 'three'
import { useThree, type ThreeEvent } from '@react-three/fiber'
import { useSceneEnv } from '@/src/house/scene/env/context'
import { BASE, heightAt, useShore } from '@/src/house/scene/env/ground'
import { createWoodMaterial, setFinish } from '@/src/house/scene/woodMaterial'
import { setWood } from '@/src/house/scene/geometry'
import { bakePaletteColors } from './recolour'
import { CANDIDATES, ROLES, usePropsState, type Role } from './store'
import { SINGLE_ROW_Z, TREE_ROLES } from './frames'
import { CASTS, loadMerged, type Loaded } from './models'
import { MODELS, type SceneryProp } from '../scenery/format'
import { getEditor, setEditor, useEditor } from '../scenery/store'

/*
 * Sandbox-only test bed for the picked 3dgarden props (scenery milestone 1). Loads the merged
 * meshopt GLB from src/house/assets (local decoder), bakes each model at the house's 1:50 scale
 * (1 m = 20 mm), and shows either the scenery.ts layout around the house (edited with the layout
 * editor, which picks props here) or a side-by-side lineup.
 */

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
  useShore() // props stand on the beach: re-place them when it changes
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

  // The set around the house: scenery.ts, as the layout editor holds it.
  const { layout } = useEditor()
  const byModel = useMemo(() => {
    const m = new Map<string, SceneryProp[]>()
    for (const p of layout) m.set(p.model, [...(m.get(p.model) ?? []), p])
    return m
  }, [layout])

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

  useEffect(() => invalidate(), [lineup, painted, invalidate])

  if (!loaded.size) return null
  return (
    <group name="prop-testbed">
      {st.lineup === 'off' &&
        MODELS.map(({ slug, role }) => {
          const { geometry, material } = look(slug)
          return <ModelInstances key={slug} geometry={geometry} material={material} props={byModel.get(slug) ?? []} casts={CASTS.includes(role)} />
        })}
      {lineup.map(({ role, slug, x, z, s }) => {
        const { geometry, material } = look(slug)
        return (
          <mesh key={slug} geometry={geometry} material={material} position={[x, heightAt(x, z), z]} scale={s} castShadow={CASTS.includes(role)} receiveShadow />
        )
      })}
    </group>
  )
}

/* ---------- The layout: one InstancedMesh per model, pickable in the editor ---------- */

const tmp = new Object3D()

function ModelInstances({ geometry, material, props, casts }: { geometry: BufferGeometry; material: Material; props: SceneryProp[]; casts: boolean }) {
  const invalidate = useThree((s) => s.invalidate)
  const shore = useShore()
  // Room to add props without rebuilding the mesh on every drop.
  const capacity = Math.max(16, Math.ceil((props.length + 1) / 16) * 16)
  const im = useMemo(() => {
    const m = new InstancedMesh(geometry, material, capacity)
    m.castShadow = casts
    m.receiveShadow = true
    return m
  }, [geometry, material, capacity, casts])
  useEffect(() => () => im.dispose(), [im])

  useLayoutEffect(() => {
    props.forEach((p, i) => {
      tmp.position.set(p.x, heightAt(p.x, p.z), p.z)
      tmp.rotation.set(0, MathUtils.degToRad(p.rot), 0)
      tmp.scale.setScalar(p.scale)
      tmp.updateMatrix()
      im.setMatrixAt(i, tmp.matrix)
    })
    im.count = props.length
    im.instanceMatrix.needsUpdate = true
    im.computeBoundingSphere()
    im.computeBoundingBox()
    invalidate()
  }, [im, props, invalidate, shore])

  const onClick = (e: ThreeEvent<MouseEvent>) => {
    const s = getEditor()
    // Place mode: the click goes through to the ground.
    if (!s.editing || s.placing || e.delta > 4 || e.instanceId === undefined) return
    e.stopPropagation()
    const p = props[e.instanceId]
    if (p) setEditor({ selected: p.id })
  }

  return <primitive object={im} onClick={onClick} />
}
