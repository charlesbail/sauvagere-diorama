import { useSyncExternalStore } from 'react'
import manifest from '@/public/sandbox-props/manifest.json'

/*
 * Scenery test run (sandbox only): 3dgarden candidates per role, swapped in place around the
 * house from the debug panel. Shared by the panel, the page and window.__props (screenshots).
 */

export type Role = keyof typeof manifest.roles
export type Candidate = (typeof manifest.roles)[Role][number]
export const ROLES = Object.keys(manifest.roles) as Role[]
export const CANDIDATES = manifest.roles as Record<Role, Candidate[]>
export const MANIFEST = manifest
export const ROLE_LABEL: Record<Role, string> = {
  'big-tree': 'big tree',
  'small-tree': 'small tree / pine',
  bush: 'bush / bramble',
  grass: 'grass',
  flowers: 'flowers',
  rock: 'rocks',
  extra: 'extra (stump)',
}

export type Lineup = 'off' | 'all' | Role
export type PropMaterial = 'original' | 'recoloured'

export interface PropsState {
  /** Show the 3dgarden props (and hide the built-in procedural ones). */
  enabled: boolean
  picks: Record<Role, string>
  lineup: Lineup
  material: PropMaterial
  /** Multipliers on the 1:50 real size. */
  treeScale: number
  groundScale: number
}

let state: PropsState = {
  enabled: false,
  picks: Object.fromEntries(ROLES.map((r) => [r, CANDIDATES[r][0].slug])) as Record<Role, string>,
  lineup: 'off',
  // The picks' settings (manifest.picked): house palette, trees ×1.55, ground props ×1.45.
  material: manifest.picked.material as PropMaterial,
  treeScale: manifest.picked.treeScale,
  groundScale: manifest.picked.groundScale,
}
const listeners = new Set<() => void>()

export function getProps() {
  return state
}
export function setProps(patch: Partial<PropsState> & { pick?: [Role, string] }) {
  const { pick, ...rest } = patch
  state = { ...state, ...rest, picks: pick ? { ...state.picks, [pick[0]]: pick[1] } : { ...state.picks, ...rest.picks } }
  listeners.forEach((l) => l())
}
export function subscribeProps(l: () => void) {
  listeners.add(l)
  return () => void listeners.delete(l)
}
export function usePropsState() {
  return useSyncExternalStore(subscribeProps, getProps, getProps)
}
