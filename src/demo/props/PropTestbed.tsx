'use client'

import { useEffect, useMemo } from 'react'
import type { BufferGeometry, Material } from 'three'
import { useThree, type ThreeEvent } from '@react-three/fiber'
import { useSceneEnv } from '@/src/house/scene/env/context'
import { BASE, heightAt, useShore } from '@/src/house/scene/env/ground'
import { CASTS, type PropModel } from '@/src/house/scene/env/scenery/models'
import { PropInstances, usePaintedModels, usePropModels } from '@/src/house/scene/env/scenery/Scenery'
import { CANDIDATES, ROLES, usePropsState, type Role } from './store'
import { SINGLE_ROW_Z, TREE_ROLES } from './frames'
import { MODELS, type SceneryProp } from '../scenery/format'
import { getEditor, setEditor, useEditor } from '../scenery/store'

/*
 * Sandbox debug view of the 3dgarden props. Same models, material and placement code as the
 * house module (scene/env/scenery), but the layout is the one the layout editor holds (live
 * edits, picking), and it can also show the candidates side by side or with their original textures.
 */

/* ---------- Lineups: candidates side by side in front of the house ---------- */

// Front zone of the island: z from the base's front edge (≈ 85) to ≈ 250.
const ROW_Z: Record<Role, number> = { 'big-tree': BASE.hz + 25, 'small-tree': BASE.hz + 62, bush: BASE.hz + 95, rock: BASE.hz + 122, extra: BASE.hz + 122, grass: BASE.hz + 145, flowers: BASE.hz + 162 }

function lineupLayout(items: PropModel[], z: number, gap: number) {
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
  const models = usePropModels()
  const loaded = models ?? EMPTY
  // House palette / painted wood (the house's look), unless comparing with the original textures.
  const painted = usePaintedModels(st.material === 'recoloured' ? models : null, env.uniforms, detail)

  const look = (slug: string): { geometry: BufferGeometry; material: Material } => {
    const l = loaded.get(slug)!
    return painted.get(slug) ?? { geometry: l.geometry, material: l.original }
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
      return lineupLayout(items, z, gap / s).map(({ l, x, z }) => ({ role, slug: l.slug, x: x * s + xOff, z, s }))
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
          return <PropInstances key={slug} geometry={geometry} material={material} props={byModel.get(slug) ?? []} casts={CASTS.includes(role)} onPick={pick} />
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

const EMPTY = new Map<string, PropModel>()

/** Layout editor: a click on a prop selects it (place mode lets the click through to the ground). */
function pick(p: SceneryProp, e: ThreeEvent<MouseEvent>) {
  const s = getEditor()
  if (!s.editing || s.placing || e.delta > 4) return
  e.stopPropagation()
  setEditor({ selected: p.id })
}
