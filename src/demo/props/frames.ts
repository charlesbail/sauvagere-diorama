import { BASE } from '@/src/house/scene/env/ground'
import { CANDIDATES, type Role } from './store'

/* Lineup placement shared by the test bed and window.__props (no three.js here: page chunk). */

export const TREE_ROLES: Role[] = ['big-tree', 'small-tree']
/** z of a single-role lineup row: in front of the house, in front of the path's last stone. */
export const SINGLE_ROW_Z = BASE.hz + 138

/** Where a lineup row sits, for framing it in screenshots (centre, half extents in mm). */
export function lineupFrame(role: Role | 'all', treeScale = 1, groundScale = 1): { point: [number, number, number]; half: { w: number; h: number } } {
  if (role === 'all') return { point: [0, 40, BASE.hz + 90], half: { w: 300, h: 130 } }
  const s = TREE_ROLES.includes(role) ? treeScale : groundScale
  const list = CANDIDATES[role]
  const gap = role === 'grass' || role === 'flowers' ? 8 : 16
  // Same sums as the test bed's row: widths at 1:50 (×20 mm per m) plus the gaps.
  const width = (list.reduce((a, c) => a + c.size_m[0] * 20, 0) * s + gap * (list.length - 1)) / 2
  const height = Math.max(...list.map((c) => c.size_m[1] * 20)) * s
  return { point: [0, height * 0.45, SINGLE_ROW_Z], half: { w: Math.max(30, width * 1.08), h: Math.max(16, height * 0.6) } }
}
