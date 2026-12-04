import { useEffect, useLayoutEffect, useMemo, useState } from 'react'
import { InstancedMesh, MathUtils, Object3D, type BufferGeometry, type Material } from 'three'
import { useThree, type ThreeEvent } from '@react-three/fiber'
import { scenery, type SceneryProp } from '../../../config/scenery'
import type { WoodUniforms } from '../../woodMaterial'
import { heightAt, useShore } from '../ground'
import { CASTS, loadPropModels, paintModel, type PropModel } from './models'

/*
 * The island's props: the 3dgarden models placed by config/scenery.ts (written by the sandbox's
 * layout editor), in the house palette and painted-wood material. One InstancedMesh per model.
 * The GLB (≈ 90 KB) loads after the house is on screen; the props pop in when it arrives.
 */

/** Loads the props once; null until they arrive. */
export function usePropModels() {
  const [models, setModels] = useState<Map<string, PropModel> | null>(null)
  useEffect(() => {
    let alive = true
    loadPropModels().then(
      (m) => alive && setModels(m),
      (e) => console.error('[house] scenery props failed to load', e),
    )
    return () => {
      alive = false
    }
  }, [])
  return models
}

/** Painted (house palette) copies of the models, disposed with the wood detail / uniforms. */
export function usePaintedModels(models: Map<string, PropModel> | null, uniforms: WoodUniforms, detail: 0 | 1) {
  const painted = useMemo(() => {
    const out = new Map<string, { geometry: BufferGeometry; material: Material }>()
    models?.forEach((m, slug) => out.set(slug, paintModel(m, uniforms, detail)))
    return out
  }, [models, uniforms, detail])
  useEffect(() => () => painted.forEach((p) => (p.geometry.dispose(), p.material.dispose())), [painted])
  return painted
}

export function Scenery({ uniforms, detail }: { uniforms: WoodUniforms; detail: 0 | 1 }) {
  const models = usePropModels()
  const painted = usePaintedModels(models, uniforms, detail)
  const byModel = useMemo(() => {
    const m = new Map<string, SceneryProp[]>()
    for (const p of scenery) m.set(p.model, [...(m.get(p.model) ?? []), p])
    return m
  }, [])

  if (!models) return null
  return (
    <group name="scenery">
      {[...byModel].map(([slug, props]) => {
        const p = painted.get(slug)
        const m = models.get(slug)
        if (!p || !m) return null
        return <PropInstances key={slug} geometry={p.geometry} material={p.material} props={props} casts={CASTS.includes(m.role)} />
      })}
    </group>
  )
}

/* ---------- One model, all its placements ---------- */

const tmp = new Object3D()

export function PropInstances({
  geometry,
  material,
  props,
  casts,
  onPick,
}: {
  geometry: BufferGeometry
  material: Material
  props: SceneryProp[]
  casts: boolean
  /** Click on one placement (the sandbox's layout editor). */
  onPick?: (p: SceneryProp, e: ThreeEvent<MouseEvent>) => void
}) {
  const invalidate = useThree((s) => s.invalidate)
  const shore = useShore() // props stand on the beach: re-place them when it changes
  // Room to add props (layout editor) without rebuilding the mesh on every drop.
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

  const onClick = onPick
    ? (e: ThreeEvent<MouseEvent>) => {
        const p = e.instanceId === undefined ? undefined : props[e.instanceId]
        if (p) onPick(p, e)
      }
    : undefined
  return <primitive object={im} onClick={onClick} />
}
