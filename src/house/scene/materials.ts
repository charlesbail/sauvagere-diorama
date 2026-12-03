import { useEffect, useMemo } from 'react'
import { MeshStandardMaterial } from 'three'
import { useThree } from '@react-three/fiber'
import type { PaintKey } from '../config/houseConfig'
import type { Look, Slot, SurfaceSpec } from '../config/looks'

export interface HouseMaterials {
  slot: Record<Slot, MeshStandardMaterial>
  paint: Record<PaintKey, MeshStandardMaterial>
}

const SLOTS: Slot[] = ['walls', 'tower', 'pyramid', 'roof', 'roofUnder', 'base', 'slot', 'interior']
const PAINTS: PaintKey[] = ['navy', 'salmon', 'blue', 'white']

function apply(m: MeshStandardMaterial, s: SurfaceSpec) {
  m.color.set(s.color)
  m.roughness = s.roughness
  m.metalness = 0
}

/**
 * One material per slot / paint colour, created once and updated in place when the look
 * changes (no shader recompiles, no re-allocation). M2 swaps these for the wood/paint shaders.
 */
export function useHouseMaterials(look: Look): HouseMaterials {
  const invalidate = useThree((s) => s.invalidate)
  const mats = useMemo<HouseMaterials>(() => {
    const make = () => new MeshStandardMaterial()
    return {
      slot: Object.fromEntries(SLOTS.map((k) => [k, make()])) as HouseMaterials['slot'],
      paint: Object.fromEntries(PAINTS.map((k) => [k, make()])) as HouseMaterials['paint'],
    }
  }, [])

  useEffect(() => {
    SLOTS.forEach((k) => apply(mats.slot[k], look.slots[k]))
    PAINTS.forEach((k) => apply(mats.paint[k], { color: look.paint[k], finish: 'paint', roughness: 0.88 }))
    invalidate()
  }, [look, mats, invalidate])

  useEffect(
    () => () => {
      Object.values(mats.slot).forEach((m) => m.dispose())
      Object.values(mats.paint).forEach((m) => m.dispose())
    },
    [mats],
  )

  return mats
}
