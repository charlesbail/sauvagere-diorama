import { BASE, insideIsland, onBase, rng } from '@/src/house/scene/env/ground'
import { CANDIDATES, ROLES, type Role } from '../props/store'
import { TREE_ROLES, nextId, type SceneryProp } from './format'

/*
 * The hand-placed set the prop test bed used before the layout editor (scenery milestone 1),
 * as a layout. Only used when scenery.ts is still empty; Save writes it to the file.
 */

type Spot = [x: number, z: number, s?: number]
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

export function seedLayout(): SceneryProp[] {
  const out: SceneryProp[] = []
  for (const role of ROLES) {
    const model = CANDIDATES[role][0].slug
    const r = rng(ROLES.indexOf(role) + 3)
    const k = TREE_ROLES.includes(role) ? 1.55 : 1.45
    for (const [x, z, s = 1] of SPOTS[role]) {
      out.push({ id: nextId(model, out), model, x, z, rot: r() * 360, scale: s * k })
    }
  }
  return out
}
