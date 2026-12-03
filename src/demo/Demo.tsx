'use client'

import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import dynamic from 'next/dynamic'
import {
  HouseScene,
  SAMPLE_MESSAGES,
  dateAtLocalHours,
  localHours,
  sunPosition,
  type CameraShot,
  type Conditions,
  type HouseHandle,
  type LookName,
  type LookOverrides,
  type PaperParams,
  type QualitySetting,
  type QualityTier,
  type SceneMode,
  type WeatherType,
} from '@/src/house'
import { DEFAULT_ENV, WEATHER, type EnvState, type SharedState } from './state'
import { getProps, setProps, usePropsState } from './props/store'
import { lineupFrame } from './props/frames'
import { EditorPanel } from './scenery/EditorPanel'
import { useEditor } from './scenery/store'

// 3dgarden scenery test run (debug only): its own chunk, with GLTFLoader + DRACOLoader.
// React.lazy (not next/dynamic): it renders inside the R3F canvas, where only three.js elements are allowed.
const PropTestbed = lazy(() => import('./props/PropTestbed').then((m) => ({ default: m.PropTestbed })))
// Layout editor, in-canvas half (camera, grid, gizmo). Same chunk rules as the test bed.
const SceneryEditor = lazy(() => import('./scenery/SceneryEditor').then((m) => ({ default: m.SceneryEditor })))

// Tuning GUI (leva): on by default in the sandbox (hide it with ?nodebug), never part of the house module.
const DebugPanel = dynamic(() => import('./DebugPanel'), { ssr: false })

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
  const [mode, setMode] = useState<SceneMode>('diorama')
  const [env, setEnv] = useState<EnvState>(DEFAULT_ENV)
  const [conditions, setConditions] = useState<Conditions | null>(null)
  const [playing, setPlaying] = useState(false)
  const [paper, setPaper] = useState<PaperParams | undefined>()
  const [fov, setFov] = useState(25)
  const props = usePropsState()
  const editor = useEditor()

  const shared = useMemo<SharedState>(
    () => ({ look, mode, roofOpen, quality, autoRotate, playing, env }),
    [look, mode, roofOpen, quality, autoRotate, playing, env],
  )
  const setShared = useCallback((s: SharedState) => {
    setLook(s.look)
    setMode(s.mode)
    setRoofOpen(s.roofOpen)
    setQuality(s.quality)
    setAutoRotate(s.autoRotate)
    setPlaying(s.playing)
    setEnv(s.env)
  }, [])

  // Play the 24 h cycle in ~48 s (state updates capped at 30/s).
  useEffect(() => {
    if (!playing) return
    let last = performance.now()
    const id = setInterval(() => {
      const now = performance.now()
      const dt = (now - last) / 1000
      last = now
      setEnv((e) => ({ ...e, manualTime: true, time: (e.time + dt * 0.5) % 24 }))
    }, 33)
    return () => clearInterval(id)
  }, [playing])

  // Screenshot / test hook (debug only).
  useEffect(() => {
    if (!debug) return
    const w = window as unknown as { __demo?: unknown }
    w.__demo = {
      setEnv: (e: Partial<EnvState>) => setEnv((s) => ({ ...s, ...e })),
      setMode,
      setLook,
      setRoofOpen,
      setQuality,
      print: (text: string, opts?: Partial<PaperParams>) => house.current?.printMessage(text, opts),
      pausePrint: (p: boolean) => house.current?.setPrintPaused(p),
      clearTicket: () => house.current?.clearTicket(),
      sun: (h: number) => sunPosition(dateAtLocalHours(h)),
    }
    ;(window as unknown as { __props?: unknown }).__props = { get: getProps, set: setProps, frame: lineupFrame }
    return () => {
      delete w.__demo
      delete (window as unknown as { __props?: unknown }).__props
    }
  }, [debug])

  useEffect(() => setDebug(!new URLSearchParams(window.location.search).has('nodebug')), [])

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
          debug={debug}
          look={look}
          overrides={overrides}
          roofOpen={roofOpen}
          mode={mode}
          time={env.manualTime ? env.time : undefined}
          weather={env.manualWeather ? { type: env.type, intensity: env.intensity, wind: env.wind, snowAccumulation: env.snow } : undefined}
          paper={paper}
          fov={fov}
          onConditions={setConditions}
          quality={quality}
          autoRotate={autoRotate}
          onQualityChange={setTier}
          className="h-[62dvh] w-full rounded-3xl bg-[#E8E4DE] shadow-sm"
          scenery={{ props: !(debug && props.enabled) }}
        >
          {debug && props.enabled && (
            <Suspense fallback={null}>
              <PropTestbed />
            </Suspense>
          )}
          {debug && (props.enabled || editor.editing) && (
            <Suspense fallback={null}>
              <SceneryEditor />
            </Suspense>
          )}
        </HouseScene>
      ) : (
        <div className="grid h-[62dvh] place-items-center rounded-3xl border border-dashed border-brand/30 text-sm opacity-60">
          Scene unmounted
        </div>
      )}

      {debug && <EditorPanel />}

      <div className="flex flex-wrap gap-2">
        {SHOTS.map((s) => (
          <button key={s.id} className="btn" onClick={() => house.current?.setCameraShot(s.id)}>
            {s.label}
          </button>
        ))}
        <button className="btn" aria-pressed={autoRotate} onClick={() => setAutoRotate((v) => !v)}>
          Auto-rotate
        </button>
        <button className="btn" aria-pressed={roofOpen} onClick={() => setRoofOpen((v) => !v)}>
          {roofOpen ? 'Close roof' : 'Lift roof'}
        </button>
        <button className="btn" onClick={() => house.current?.printMessage(SAMPLE_MESSAGES[Math.floor(Math.random() * SAMPLE_MESSAGES.length)])}>
          Print a message
        </button>
      </div>

      <section className="grid gap-3 rounded-2xl bg-white/70 p-4 text-sm shadow-sm" aria-label="Time and weather">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="font-semibold">Time & weather</h2>
          {conditions && (
            <span className="text-xs opacity-60">
              {formatHours(localHours(conditions.date))} in Vaugneray · {conditions.weather.type} {Math.round(conditions.weather.intensity * 100)}% · {conditions.source}
            </span>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {(['studio', 'diorama'] as const).map((m) => (
            <button key={m} className="btn" aria-pressed={mode === m} onClick={() => setMode(m)}>
              {m === 'studio' ? 'Studio' : 'Diorama'}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-3">
          <input type="checkbox" checked={env.manualTime} onChange={(e) => setEnv({ ...env, manualTime: e.target.checked })} />
          <span className="w-14">Time</span>
          <input
            type="range"
            min={0}
            max={24}
            step={0.25}
            value={env.manualTime ? env.time : conditions ? localHours(conditions.date) : 12}
            onChange={(e) => setEnv({ ...env, manualTime: true, time: Number(e.target.value) })}
            className="flex-1"
            aria-label="Time of day"
          />
          <span className="w-12 tabular-nums">{env.manualTime ? formatHours(env.time) : 'live'}</span>
          <button className="btn" aria-pressed={playing} onClick={() => setPlaying((p) => !p)}>
            {playing ? 'Pause' : 'Play'}
          </button>
        </label>
        <label className="flex items-center gap-3">
          <input type="checkbox" checked={env.manualWeather} onChange={(e) => setEnv({ ...env, manualWeather: e.target.checked })} />
          <span className="w-14">Weather</span>
          <select
            value={env.type}
            onChange={(e) => setEnv({ ...env, manualWeather: true, type: e.target.value as WeatherType })}
            className="field flex-1"
            aria-label="Weather type"
          >
            {WEATHER.map((w) => (
              <option key={w} value={w}>
                {w}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-3">
          <span className="w-20">Intensity</span>
          <input type="range" min={0} max={1} step={0.05} value={env.intensity} onChange={(e) => setEnv({ ...env, manualWeather: true, intensity: Number(e.target.value) })} className="flex-1" />
          <span className="w-10 tabular-nums">{Math.round(env.intensity * 100)}%</span>
        </label>
        <label className="flex items-center gap-3">
          <span className="w-20">Wind</span>
          <input type="range" min={0} max={15} step={0.5} value={env.wind} onChange={(e) => setEnv({ ...env, manualWeather: true, wind: Number(e.target.value) })} className="flex-1" />
          <span className="w-10 tabular-nums">{env.wind} m/s</span>
        </label>
        <p className="text-xs opacity-60">Unticked = live: the clock and Open-Meteo weather in Vaugneray.</p>
      </section>

      {debug && (
        <DebugPanel house={house} shared={shared} setShared={setShared} tier={tier} onOverrides={setOverrides} onPaper={setPaper} onFov={setFov} />
      )}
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
        .btn:disabled { opacity: .4; }
        .btn-sm { padding: .25rem .7rem; font-size: .8rem; }
        .btn-ghost { background: transparent; color: #232B5D; box-shadow: inset 0 0 0 1px #232B5D55; }
        .field { border-radius: .5rem; border: 1px solid #232B5D33; background: #fff; padding: .25rem .5rem; }
      `}</style>
    </main>
  )
}

function formatHours(h: number) {
  const m = Math.round(h * 60) % (24 * 60)
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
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
