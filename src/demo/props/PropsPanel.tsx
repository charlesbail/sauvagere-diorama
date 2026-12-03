'use client'

import { useEffect } from 'react'
import { folder, useControls } from 'leva'
import { CANDIDATES, MANIFEST, ROLES, ROLE_LABEL, getProps, setProps, subscribeProps, type Lineup, type PropMaterial, type Role } from './store'

/*
 * "Props" section of the debug GUI (scenery milestone 1): pick one 3dgarden candidate per role,
 * see all candidates side by side, and compare their original textures with the house palette.
 */

const kb = (b: number) => `${(b / 1024).toFixed(1)} KB`
const optionsFor = (r: Role) => Object.fromEntries(CANDIDATES[r].map((c) => [`${c.title} · ${c.triangles} tris · ${kb(c.bytes)}`, c.slug]))

export function PropsPanel() {
  const s0 = getProps()
  const [, set, get] = useControls(() => ({
    Props: folder(
      {
        propsOn: { value: s0.enabled, label: '3dgarden props', onChange: (v: boolean) => setProps({ enabled: v }), transient: false },
        lineup: {
          value: s0.lineup,
          options: { 'off (set around house)': 'off', 'all side by side': 'all', ...Object.fromEntries(ROLES.map((r) => [`${ROLE_LABEL[r]} only`, r])) },
          onChange: (v: Lineup) => setProps({ lineup: v }),
          transient: false,
        },
        propMaterial: {
          value: s0.material,
          label: 'material',
          options: { 'original textures': 'original', 'house palette / painted wood': 'recoloured' },
          onChange: (v: PropMaterial) => setProps({ material: v }),
          transient: false,
        },
        ...Object.fromEntries(
          ROLES.map((r) => [
            `pick_${r}`,
            { value: s0.picks[r], label: ROLE_LABEL[r], options: optionsFor(r), onChange: (v: string) => setProps({ pick: [r, v] }), transient: false },
          ]),
        ),
        treeScale: { value: s0.treeScale, min: 0.5, max: 2.5, step: 0.05, label: 'trees × (1 = 1:50)', onChange: (v: number) => setProps({ treeScale: v }), transient: false },
        groundScale: { value: s0.groundScale, min: 0.5, max: 4, step: 0.05, label: 'ground props ×', onChange: (v: number) => setProps({ groundScale: v }), transient: false },
        info: { value: `${MANIFEST.totals.models} candidates · ${MANIFEST.totals.triangles} tris · ${kb(MANIFEST.totals.bytes)}`, editable: false, label: 'manifest' },
      },
      { collapsed: true },
    ),
  }))

  // window.__props (screenshots) → panel.
  useEffect(
    () =>
      subscribeProps(() => {
        const p = getProps()
        const want: Record<string, unknown> = {
          propsOn: p.enabled,
          lineup: p.lineup,
          propMaterial: p.material,
          treeScale: p.treeScale,
          groundScale: p.groundScale,
          ...Object.fromEntries(ROLES.map((r) => [`pick_${r}`, p.picks[r]])),
        }
        // Only what differs: echoing the panel's own change back would loop.
        const diff = Object.fromEntries(Object.entries(want).filter(([k, v]) => get(k as never) !== v))
        if (Object.keys(diff).length) set(diff as never)
      }),
    [set, get],
  )
  return null
}
