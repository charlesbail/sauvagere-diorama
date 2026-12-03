'use client'

import { useEffect, useRef, useState } from 'react'
import dynamic from 'next/dynamic'
import { HouseScene, type CameraShot, type HouseHandle, type LookName, type LookOverrides, type QualitySetting, type QualityTier } from '@/src/house'

// Debug GUI (leva) — fetched only with ?debug, never part of the house module.
const TuningPanel = dynamic(() => import('./TuningPanel'), { ssr: false })

const SHOTS: { id: CameraShot; label: string }[] = [
  { id: 'front', label: 'Front' },
  { id: 'three-quarter', label: '¾' },
  { id: 'back-three-quarter', label: 'Back ¾' },
  { id: 'back', label: 'Back' },
  { id: 'top', label: 'Top' },
]

/** Demo page. Everything here stays in the sandbox; only src/house moves to the PWA. */
export function Demo() {
  const house = useRef<HouseHandle>(null)
  const [look, setLook] = useState<LookName>('plans')
  const [roofOpen, setRoofOpen] = useState(false)
  const [debug, setDebug] = useState(false)
  const [quality, setQuality] = useState<QualitySetting>('auto')
  const [tier, setTier] = useState<QualityTier | null>(null)
  const [autoRotate, setAutoRotate] = useState(false)
  const [mounted, setMounted] = useState(true)
  const [overrides, setOverrides] = useState<LookOverrides | undefined>()

  useEffect(() => setDebug(new URLSearchParams(window.location.search).has('debug')), [])

  return (
    <main
      className="mx-auto flex min-h-dvh max-w-3xl flex-col gap-4"
      style={{
        paddingTop: 'max(1rem, env(safe-area-inset-top))',
        paddingBottom: 'max(1rem, env(safe-area-inset-bottom))',
        paddingLeft: 'max(1rem, env(safe-area-inset-left))',
        paddingRight: 'max(1rem, env(safe-area-inset-right))',
      }}
    >
      <header className="flex items-baseline justify-between">
        <h1 className="text-xl font-bold tracking-tight">La Sauvagère</h1>
        <span className="text-xs opacity-60">Vaugneray · 3D sandbox</span>
      </header>

      {mounted ? (
        <HouseScene
          ref={house}
          look={look}
          overrides={overrides}
          roofOpen={roofOpen}
          quality={quality}
          autoRotate={autoRotate}
          onQualityChange={setTier}
          className="h-[62dvh] w-full rounded-3xl bg-[#E8E4DE] shadow-sm"
        />
      ) : (
        <div className="grid h-[62dvh] place-items-center rounded-3xl border border-dashed border-brand/30 text-sm opacity-60">
          Scene unmounted
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {SHOTS.map((s) => (
          <button key={s.id} className="btn" onClick={() => house.current?.setCameraShot(s.id)}>
            {s.label}
          </button>
        ))}
        <button className="btn" aria-pressed={roofOpen} onClick={() => setRoofOpen((v) => !v)}>
          {roofOpen ? 'Close roof' : 'Lift roof'}
        </button>
      </div>

      {debug && <TuningPanel key={look} look={look} onChange={setOverrides} />}
      {debug && (
        <section className="grid gap-3 rounded-2xl bg-white/70 p-4 text-sm shadow-sm" aria-label="Debug controls">
          <h2 className="font-semibold">Debug</h2>
          <label className="flex items-center justify-between gap-3">
            Look
            <select value={look} onChange={(e) => setLook(e.target.value as LookName)} className="field">
              <option value="plans">plans</option>
              <option value="natural">natural</option>
              <option value="plaster">plaster</option>
            </select>
          </label>
          <label className="flex items-center justify-between gap-3">
            Quality {tier && <span className="opacity-60">(now: {tier})</span>}
            <select value={quality} onChange={(e) => setQuality(e.target.value as QualitySetting)} className="field">
              <option value="auto">auto</option>
              <option value="low">low</option>
              <option value="medium">medium</option>
              <option value="high">high</option>
            </select>
          </label>
          <label className="flex items-center justify-between gap-3">
            Auto-rotate
            <input type="checkbox" checked={autoRotate} onChange={(e) => setAutoRotate(e.target.checked)} />
          </label>
          <FpsMeter />
          <button className="btn" onClick={() => setMounted((m) => !m)}>
            {mounted ? 'Unmount scene' : 'Mount scene'}
          </button>
        </section>
      )}

      <section className="space-y-2 text-sm leading-relaxed opacity-80">
        <h2 className="text-base font-semibold">Messages</h2>
        <p>Placeholder content so the page scrolls: check that scrolling over the 3D view still scrolls the page until you tap into it.</p>
        {Array.from({ length: 6 }, (_, i) => (
          <p key={i} className="rounded-xl bg-white/60 p-3">
            Message {i + 1}: Bonjour Mamie, on pense fort à toi !
          </p>
        ))}
      </section>

      <style>{`
        .btn { border-radius: 999px; background: #232B5D; color: #fff; padding: .5rem 1rem; font-size: .875rem; }
        .btn[aria-pressed="true"] { background: #F4A88A; color: #232B5D; }
        .field { border-radius: .5rem; border: 1px solid #232B5D33; background: #fff; padding: .25rem .5rem; }
      `}</style>
    </main>
  )
}

/** Rendered frames per second (0 when idle: the scene renders on demand). */
function FpsMeter() {
  const [fps, setFps] = useState(0)
  useEffect(() => {
    let last = 0
    const id = setInterval(() => {
      const h = (window as unknown as { __house?: { frames: number } }).__house
      if (!h) return
      setFps(h.frames - last)
      last = h.frames
    }, 1000)
    return () => clearInterval(id)
  }, [])
  return (
    <div className="flex justify-between">
      Rendered fps <span className="tabular-nums">{fps}</span>
    </div>
  )
}
