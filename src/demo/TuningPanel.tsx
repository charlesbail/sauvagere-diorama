'use client'

import { useEffect } from 'react'
import { Leva, folder, useControls } from 'leva'
import { looks, type LookName, type LookOverrides } from '@/src/house'

/**
 * Debug GUI for M2 tuning: palette, materials, post FX. Loaded only with ?debug.
 * (M4 adds time, weather, paper animation and preset export/import.)
 */
export default function TuningPanel({ look, onChange }: { look: LookName; onChange: (o: LookOverrides) => void }) {
  const b = looks[look]
  const r = (value: number, min: number, max: number, step = 0.01) => ({ value, min, max, step })

  const v = useControls(
    {
      Palette: folder({
        walls: b.slots.walls.color,
        tower: b.slots.tower.color,
        roof: b.slots.roof.color,
        pyramid: b.slots.pyramid.color,
        base: b.slots.base.color,
        navy: b.paint.navy,
        salmon: b.paint.salmon,
        blue: b.paint.blue,
        white: b.paint.white,
        background: b.background,
      }),
      Materials: folder({
        grainColor: b.wood.grainColor,
        grainScale: r(b.wood.grainScale, 0.05, 1),
        grainContrast: r(b.wood.grainContrast, 0, 1),
        paintGrain: r(b.wood.paintGrain, 0, 0.6),
        brush: r(b.wood.brush, 0, 1),
        variation: r(b.wood.variation, 0, 1),
        bump: r(b.wood.bump, 0, 1),
        plyThickness: r(b.wood.plyThickness, 0.5, 4, 0.1),
        wallRoughness: r(b.slots.walls.roughness, 0.3, 1),
      }),
      'Post FX': folder({
        aoIntensity: r(b.post.ao.intensity, 0, 6),
        aoRadius: r(b.post.ao.radius, 2, 60, 1),
        dofBlur: r(b.post.dof.blur, 0, 0.6),
        dofBand: r(b.post.dof.band, 0.05, 1),
        focusRange: r(b.post.dof.focusRange, 40, 1000, 10),
        bokehScale: r(b.post.dof.bokehScale, 0, 6, 0.1),
        bloomIntensity: r(b.post.bloom.intensity, 0, 2),
        bloomThreshold: r(b.post.bloom.threshold, 0, 1),
        temperature: r(b.post.grade.temperature, -1, 1),
        tint: r(b.post.grade.tint, -1, 1),
        saturation: r(b.post.grade.saturation, -1, 1),
        contrast: r(b.post.grade.contrast, -0.5, 0.5),
        brightness: r(b.post.grade.brightness, -0.5, 0.5),
        vignette: r(b.post.grade.vignette, 0, 1),
        grain: r(b.post.grain.amount, 0, 0.2, 0.005),
        grainSize: r(b.post.grain.size, 0.5, 4, 0.1),
      }),
    },
    [look],
  )

  const key = JSON.stringify(v)
  useEffect(() => {
    onChange({
      background: v.background,
      slots: {
        walls: { color: v.walls, roughness: v.wallRoughness },
        tower: { color: v.tower },
        roof: { color: v.roof },
        pyramid: { color: v.pyramid },
        base: { color: v.base },
      },
      paint: { navy: v.navy, salmon: v.salmon, blue: v.blue, white: v.white },
      wood: {
        grainColor: v.grainColor,
        grainScale: v.grainScale,
        grainContrast: v.grainContrast,
        paintGrain: v.paintGrain,
        brush: v.brush,
        variation: v.variation,
        bump: v.bump,
        plyThickness: v.plyThickness,
      },
      post: {
        ao: { intensity: v.aoIntensity, radius: v.aoRadius },
        dof: { blur: v.dofBlur, band: v.dofBand, focusRange: v.focusRange, bokehScale: v.bokehScale },
        bloom: { intensity: v.bloomIntensity, threshold: v.bloomThreshold },
        grade: { temperature: v.temperature, tint: v.tint, saturation: v.saturation, contrast: v.contrast, brightness: v.brightness, vignette: v.vignette },
        grain: { amount: v.grain, size: v.grainSize },
      },
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  return <Leva collapsed titleBar={{ title: 'Tuning' }} />
}
