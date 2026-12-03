import { useEffect, useMemo } from 'react'
import type { MeshStandardMaterial } from 'three'
import { useThree } from '@react-three/fiber'
import type { PaintKey } from '../config/houseConfig'
import type { Look, Slot } from '../config/looks'
import { applyWoodParams, createWoodMaterial, createWoodUniforms, setFinish } from './woodMaterial'

export interface HouseMaterials {
  slot: Record<Slot, MeshStandardMaterial>
  paint: Record<PaintKey, MeshStandardMaterial>
}

const SLOTS: Slot[] = ['walls', 'tower', 'pyramid', 'roof', 'roofUnder', 'base', 'slot', 'interior']
const PAINTS: PaintKey[] = ['navy', 'salmon', 'blue', 'white']

/**
 * One wood material per slot / paint colour. Created once per detail level; look changes only
 * update colours and uniforms (no shader recompiles).
 */
export function useHouseMaterials(look: Look, detail: 0 | 1): HouseMaterials {
  const invalidate = useThree((s) => s.invalidate)
  const uniforms = useMemo(() => createWoodUniforms(), [])
  const mats = useMemo<HouseMaterials>(() => {
    const make = () => createWoodMaterial(uniforms, detail)
    return {
      slot: Object.fromEntries(SLOTS.map((k) => [k, make()])) as HouseMaterials['slot'],
      paint: Object.fromEntries(PAINTS.map((k) => [k, make()])) as HouseMaterials['paint'],
    }
  }, [uniforms, detail])

  useEffect(() => {
    for (const k of SLOTS) {
      const s = look.slots[k]
      const m = mats.slot[k]
      m.color.set(s.color)
      m.roughness = s.roughness
      m.metalness = 0
      setFinish(m, s.finish)
    }
    for (const k of PAINTS) {
      const m = mats.paint[k]
      m.color.set(look.paint[k])
      m.roughness = 0.86
      m.metalness = 0
      setFinish(m, 'paint')
    }
    applyWoodParams(uniforms, look.wood)
    invalidate()
  }, [look, mats, uniforms, invalidate])

  useEffect(
    () => () => {
      Object.values(mats.slot).forEach((m) => m.dispose())
      Object.values(mats.paint).forEach((m) => m.dispose())
    },
    [mats],
  )

  return mats
}
