'use client'

import { useEffect, useRef, useState } from 'react'
import { Leva, button, folder, monitor, useControls } from 'leva'
import {
  DEFAULT_PAPER,
  SAMPLE_MESSAGES,
  looks,
  type CameraShot,
  type HouseHandle,
  type LookName,
  type LookOverrides,
  type PaperParams,
  type QualityTier,
} from '@/src/house'
import { DEFAULT_SHORE, setShore, type ShoreParams } from '@/src/house/scene/env/ground'
import { WEATHER, type SharedState } from './state'
import savedPreset from './debug-preset.json'
import { PropsPanel } from './props/PropsPanel'

/*
 * Debug GUI (PRD §8.3), loaded only with ?debug and never part of the house module.
 * Every value lives in one flat leva store, so a preset is simply that store as JSON:
 * copy / download / import / paste, auto-saved to localStorage. Save (title bar) writes it to
 * src/demo/debug-preset.json, which then serves as the defaults (dev only).
 */

const STORAGE_KEY = 'sauvagere.debug.preset.v1'
const PRESET_VERSION = 1
const DEFAULT_MESSAGE = SAMPLE_MESSAGES[0]
const DEFAULT_FOV = 25

type Flat = Record<string, unknown>

/** The look-derived values (palette, materials, post FX) of a base look. */
function lookValues(name: LookName) {
  const b = looks[name]
  return {
    background: b.background,
    walls: b.slots.walls.color,
    tower: b.slots.tower.color,
    roof: b.slots.roof.color,
    pyramid: b.slots.pyramid.color,
    base: b.slots.base.color,
    navy: b.paint.navy,
    salmon: b.paint.salmon,
    blue: b.paint.blue,
    white: b.paint.white,
    exposure: b.exposure,
    grainColor: b.wood.grainColor,
    grainScale: b.wood.grainScale,
    grainContrast: b.wood.grainContrast,
    paintGrain: b.wood.paintGrain,
    brush: b.wood.brush,
    variation: b.wood.variation,
    bump: b.wood.bump,
    plyThickness: b.wood.plyThickness,
    wallRoughness: b.slots.walls.roughness,
    ao: b.post.ao.enabled !== false,
    aoIntensity: b.post.ao.intensity,
    aoRadius: b.post.ao.radius,
    dof: b.post.dof.enabled !== false,
    dofBlur: b.post.dof.blur,
    dofBand: b.post.dof.band,
    focusRange: b.post.dof.focusRange,
    bokehScale: b.post.dof.bokehScale,
    bloom: b.post.bloom.enabled !== false,
    bloomIntensity: b.post.bloom.intensity,
    bloomThreshold: b.post.bloom.threshold,
    temperature: b.post.grade.temperature,
    tint: b.post.grade.tint,
    saturation: b.post.grade.saturation,
    contrast: b.post.grade.contrast,
    brightness: b.post.grade.brightness,
    vignette: b.post.grade.vignette,
    grain: b.post.grain.amount,
    grainSize: b.post.grain.size,
  }
}
const LOOK_KEYS = Object.keys(lookValues('plans'))

function sharedToFlat(s: SharedState): Flat {
  return {
    look: s.look,
    mode: s.mode,
    roofOpen: s.roofOpen,
    quality: s.quality,
    autoRotate: s.autoRotate,
    dayCycle: s.playing,
    liveTime: !s.env.manualTime,
    time: s.env.time,
    liveWeather: !s.env.manualWeather,
    weather: s.env.type,
    intensity: s.env.intensity,
    wind: s.env.wind,
    snowAuto: s.env.snow === undefined,
    snowCover: s.env.snow ?? 0,
  }
}
const SHARED_KEYS = Object.keys(sharedToFlat({ look: 'plans', mode: 'diorama', roofOpen: false, quality: 'auto', autoRotate: false, playing: false, env: { manualTime: false, time: 0, manualWeather: false, type: 'clear', intensity: 0, wind: 0 } }))

function flatToShared(v: Flat, prev: SharedState): SharedState {
  return {
    look: v.look as SharedState['look'],
    mode: v.mode as SharedState['mode'],
    roofOpen: v.roofOpen as boolean,
    quality: v.quality as SharedState['quality'],
    autoRotate: v.autoRotate as boolean,
    playing: v.dayCycle as boolean,
    env: {
      ...prev.env,
      manualTime: !v.liveTime,
      time: v.time as number,
      manualWeather: !v.liveWeather,
      type: v.weather as SharedState['env']['type'],
      intensity: v.intensity as number,
      wind: v.wind as number,
      snow: v.snowAuto ? undefined : (v.snowCover as number),
    },
  }
}

function paperFrom(v: Flat): PaperParams {
  return {
    paperWidth: v.paperWidth as number,
    paperLength: v.paperLength as number,
    feedSpeed: v.feedSpeed as number,
    stepped: v.stepped as boolean,
    stepInterval: v.stepInterval as number,
    curl: v.curl as number,
    stiffness: v.stiffness as number,
    cameraFollow: v.cameraFollow as boolean,
    shakeAmount: v.shakeAmount as number,
    paperColor: v.paperColor as string,
    inkColor: v.inkColor as string,
    fontSize: v.fontSize as number,
    grain: v.paperGrain as number,
  }
}

function overridesFrom(v: Flat): LookOverrides {
  const n = (k: string) => v[k] as number
  const c = (k: string) => v[k] as string
  return {
    background: c('background'),
    exposure: n('exposure'),
    slots: {
      walls: { color: c('walls'), roughness: n('wallRoughness') },
      tower: { color: c('tower') },
      roof: { color: c('roof') },
      pyramid: { color: c('pyramid') },
      base: { color: c('base') },
    },
    paint: { navy: c('navy'), salmon: c('salmon'), blue: c('blue'), white: c('white') },
    wood: {
      grainColor: c('grainColor'),
      grainScale: n('grainScale'),
      grainContrast: n('grainContrast'),
      paintGrain: n('paintGrain'),
      brush: n('brush'),
      variation: n('variation'),
      bump: n('bump'),
      plyThickness: n('plyThickness'),
    },
    post: {
      ao: { enabled: v.ao as boolean, intensity: n('aoIntensity'), radius: n('aoRadius') },
      dof: { enabled: v.dof as boolean, blur: n('dofBlur'), band: n('dofBand'), focusRange: n('focusRange'), bokehScale: n('bokehScale') },
      bloom: { enabled: v.bloom as boolean, intensity: n('bloomIntensity'), threshold: n('bloomThreshold') },
      grade: {
        temperature: n('temperature'),
        tint: n('tint'),
        saturation: n('saturation'),
        contrast: n('contrast'),
        brightness: n('brightness'),
        vignette: n('vignette'),
      },
      grain: { amount: n('grain'), size: n('grainSize') },
    },
  }
}

/** Beach and lagoon (diorama): panel keys → shore params. */
const SHORE_KEYS: Record<keyof ShoreParams, string> = {
  band: 'shoreBand',
  height: 'shoreHeight',
  curve: 'shoreCurve',
  grassFrom: 'grassFrom',
  grassTo: 'grassTo',
  grass: 'grassColor',
  sand: 'sandColor',
  wetSand: 'wetSandColor',
  shallow: 'shallowColor',
  lagoon: 'lagoonColor',
  deep: 'deepColor',
  shallowWidth: 'shallowWidth',
}
const shoreFlat = (p: ShoreParams): Flat => Object.fromEntries(Object.entries(SHORE_KEYS).map(([k, flat]) => [flat, p[k as keyof ShoreParams]]))
const shoreFrom = (v: Flat) => Object.fromEntries(Object.entries(SHORE_KEYS).map(([k, flat]) => [k, v[flat]])) as unknown as ShoreParams

const same = (a: unknown, b: unknown) => (typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) < 1e-6 : a === b)

export interface DebugPanelProps {
  house: { current: HouseHandle | null }
  shared: SharedState
  setShared: (s: SharedState) => void
  tier: QualityTier | null
  onOverrides: (o: LookOverrides) => void
  onPaper: (p: PaperParams) => void
  onFov: (fov: number) => void
}

export default function DebugPanel({ house, shared, setShared, tier, onOverrides, onPaper, onFov }: DebugPanelProps) {
  // Buttons are created once: they read the latest values through refs.
  const live = useRef({ v: {} as Flat, shared, paused: false })
  live.current.shared = shared
  const importing = useRef(false)
  // Keys the page just pushed into the panel: never sent back (the panel may snap them to its
  // slider step, and echoing that while the page keeps moving would ping-pong forever).
  const fromApp = useRef(new Set<string>())
  const setRef = useRef<(v: Flat) => void>(() => {})

  const r = (value: number, min: number, max: number, step = 0.01) => ({ value, min, max, step })
  const initialLook = lookValues(shared.look)
  const s0 = sharedToFlat(shared)
  const shot = (id: CameraShot) => button(() => house.current?.setCameraShot(id))

  const [v, set] = useControls(() => ({
    Look: folder({
      look: { value: shared.look, options: ['plans', 'natural', 'plaster'] },
      background: initialLook.background,
      walls: initialLook.walls,
      tower: initialLook.tower,
      roof: initialLook.roof,
      pyramid: initialLook.pyramid,
      base: initialLook.base,
      navy: initialLook.navy,
      salmon: initialLook.salmon,
      blue: initialLook.blue,
      white: initialLook.white,
      exposure: r(initialLook.exposure, 0.4, 2),
    }, { collapsed: true }),
    Materials: folder(
      {
        grainColor: initialLook.grainColor,
        grainScale: r(initialLook.grainScale, 0.05, 1),
        grainContrast: r(initialLook.grainContrast, 0, 1),
        paintGrain: r(initialLook.paintGrain, 0, 0.6),
        brush: r(initialLook.brush, 0, 1),
        variation: r(initialLook.variation, 0, 1),
        bump: r(initialLook.bump, 0, 1),
        plyThickness: r(initialLook.plyThickness, 0.5, 4, 0.1),
        wallRoughness: r(initialLook.wallRoughness, 0.3, 1),
      },
      { collapsed: true },
    ),
    Camera: folder(
      {
        fov: r(DEFAULT_FOV, 12, 60, 1),
        autoRotate: s0.autoRotate as boolean,
        Front: shot('front'),
        '¾': shot('three-quarter'),
        'Back ¾': shot('back-three-quarter'),
        Back: shot('back'),
        Top: shot('top'),
      },
      { collapsed: true },
    ),
    Time: folder(
      {
        liveTime: { value: s0.liveTime as boolean, label: 'live clock' },
        time: r(s0.time as number, 0, 24, 0.01),
        dayCycle: { value: s0.dayCycle as boolean, label: 'play 24 h' },
      },
      { collapsed: true },
    ),
    Weather: folder(
      {
        liveWeather: { value: s0.liveWeather as boolean, label: 'live weather' },
        weather: { value: s0.weather as string, options: WEATHER },
        intensity: r(s0.intensity as number, 0, 1, 0.05),
        wind: r(s0.wind as number, 0, 15, 0.5),
        snowAuto: { value: s0.snowAuto as boolean, label: 'snow cover auto' },
        snowCover: r(s0.snowCover as number, 0, 1, 0.05),
      },
      { collapsed: true },
    ),
    Environment: folder(
      {
        mode: { value: shared.mode, options: ['diorama', 'studio'] },
        Beach: folder({
          shoreBand: { ...r(DEFAULT_SHORE.band, 20, 200, 1), label: 'slope width' },
          shoreHeight: { ...r(DEFAULT_SHORE.height, 2, 40, 0.5), label: 'height' },
          shoreCurve: { ...r(DEFAULT_SHORE.curve, 1, 5, 0.05), label: 'slope curve', hint: '1 = straight ramp, higher = flatter top, steeper at the water' },
          grassFrom: { ...r(DEFAULT_SHORE.grassFrom, 0, 1, 0.01), label: 'grass from' },
          grassTo: { ...r(DEFAULT_SHORE.grassTo, 0, 1, 0.01), label: 'grass to' },
          grassColor: { value: DEFAULT_SHORE.grass, label: 'grass' },
          sandColor: { value: DEFAULT_SHORE.sand, label: 'sand' },
          wetSandColor: { value: DEFAULT_SHORE.wetSand, label: 'wet sand' },
        }),
        Water: folder({
          shallowColor: { value: DEFAULT_SHORE.shallow, label: 'shallow' },
          lagoonColor: { value: DEFAULT_SHORE.lagoon, label: 'lagoon' },
          deepColor: { value: DEFAULT_SHORE.deep, label: 'deep' },
          shallowWidth: { ...r(DEFAULT_SHORE.shallowWidth, 20, 400, 5), label: 'shallow width' },
        }),
      },
      { collapsed: true },
    ),
    'Post FX': folder(
      {
        ao: initialLook.ao,
        aoIntensity: r(initialLook.aoIntensity, 0, 6),
        aoRadius: r(initialLook.aoRadius, 2, 60, 1),
        dof: { value: initialLook.dof, label: 'dof / tilt' },
        dofBlur: r(initialLook.dofBlur, 0, 0.6),
        dofBand: r(initialLook.dofBand, 0.05, 1),
        focusRange: r(initialLook.focusRange, 40, 1000, 10),
        bokehScale: r(initialLook.bokehScale, 0, 6, 0.1),
        bloom: initialLook.bloom,
        bloomIntensity: r(initialLook.bloomIntensity, 0, 2),
        bloomThreshold: r(initialLook.bloomThreshold, 0, 1),
        temperature: r(initialLook.temperature, -1, 1),
        tint: r(initialLook.tint, -1, 1),
        saturation: r(initialLook.saturation, -1, 1),
        contrast: r(initialLook.contrast, -0.5, 0.5),
        brightness: r(initialLook.brightness, -0.5, 0.5),
        vignette: r(initialLook.vignette, 0, 1),
        grain: r(initialLook.grain, 0, 0.2, 0.005),
        grainSize: r(initialLook.grainSize, 0.5, 4, 0.1),
      },
      { collapsed: true },
    ),
    Paper: folder({
      message: { value: DEFAULT_MESSAGE, rows: 4 },
      Play: button(() => house.current?.printMessage(live.current.v.message as string)),
      'Pause / resume': button(() => {
        live.current.paused = !live.current.paused
        house.current?.setPrintPaused(live.current.paused)
      }),
      Reset: button(() => {
        live.current.paused = false
        house.current?.clearTicket()
      }),
      'Random message': button(() => {
        const cur = live.current.v.message
        const pool = SAMPLE_MESSAGES.filter((m) => m !== cur)
        setRef.current({ message: pool[Math.floor(Math.random() * pool.length)] })
      }),
      paperWidth: r(DEFAULT_PAPER.paperWidth, 30, 80, 1),
      paperLength: { ...r(DEFAULT_PAPER.paperLength, 0, 300, 5), hint: '0 = fit the text' },
      feedSpeed: r(DEFAULT_PAPER.feedSpeed, 4, 80, 1),
      stepped: DEFAULT_PAPER.stepped,
      stepInterval: r(DEFAULT_PAPER.stepInterval, 0, 0.5),
      curl: r(DEFAULT_PAPER.curl, 0, 1),
      stiffness: r(DEFAULT_PAPER.stiffness, 0, 1),
      cameraFollow: DEFAULT_PAPER.cameraFollow,
      shakeAmount: r(DEFAULT_PAPER.shakeAmount, 0, 2, 0.05),
      paperColor: DEFAULT_PAPER.paperColor,
      inkColor: DEFAULT_PAPER.inkColor,
      fontSize: r(DEFAULT_PAPER.fontSize, 2, 6, 0.1),
      paperGrain: { ...r(DEFAULT_PAPER.grain, 0, 1), label: 'grain' },
    }, { collapsed: true }),
    Roof: folder({ roofOpen: { value: s0.roofOpen as boolean, label: 'lifted' } }, { collapsed: true }),
    Performance: folder(
      {
        quality: { value: shared.quality as string, options: ['auto', 'low', 'medium', 'high'] },
        fps: monitor(fpsSampler(), { graph: true, interval: 500 }),
        dpr: monitor(() => (window as unknown as { __house?: { gl: { getPixelRatio(): number } } }).__house?.gl.getPixelRatio() ?? 0, { interval: 1000 }),
      },
      { collapsed: true },
    ),
    Presets: folder(
      {
        'Copy JSON': button(() => void navigator.clipboard?.writeText(presetJson(live.current.v))),
        'Download JSON': button(() => download(presetJson(live.current.v))),
        'Import file': button(() => pickFile((text) => importPreset(text))),
        'Paste JSON': button(() => {
          const text = window.prompt('Paste a preset (JSON)')
          if (text) importPreset(text)
        }),
        'Reset all': button(() => {
          localStorage.removeItem(STORAGE_KEY)
          applyValues({ ...defaults(), ...sharedToFlat(live.current.shared) })
        }),
      },
      { collapsed: true },
    ),
  }))
  setRef.current = set as (v: Flat) => void
  live.current.v = v as Flat

  function applyValues(values: Flat) {
    importing.current = true
    setRef.current(values)
  }
  function importPreset(text: string) {
    const values = parsePreset(text)
    if (values) applyValues(values)
    else window.alert('Not a La Sauvagère preset.')
  }

  // Restore the auto-saved tuning once (look, materials, post FX, paper, FOV). Time, weather,
  // mode and roof start from the page defaults; imported presets still set them.
  useEffect(() => {
    const saved = localStorage.getItem(STORAGE_KEY)
    // Repo preset first, then this browser's auto-save on top.
    const values = { ...(parsePreset(JSON.stringify(savedPreset)) ?? {}), ...((saved && parsePreset(saved)) || {}) }
    for (const k of SHARED_KEYS) if (k !== 'look') delete values[k]
    if (!Object.keys(values).length) return
    applyValues(values)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Panel → app.
  const prev = useRef<Flat | null>(null)
  const last = useRef({ o: '', p: '', fov: 0 })
  const key = JSON.stringify(v)
  useEffect(() => {
    const cur = v as Flat
    const was = prev.current
    prev.current = cur
    // Picking another base look in the panel loads its palette, materials and post values.
    if (was && cur.look !== was.look && !importing.current) {
      setRef.current(lookValues(cur.look as LookName))
      return
    }
    importing.current = false
    // Only hand over what changed: new override objects rebuild materials.
    const o = overridesFrom(cur)
    const p = paperFrom(cur)
    const sent = last.current
    if (JSON.stringify(o) !== sent.o) onOverrides(o)
    if (JSON.stringify(p) !== sent.p) onPaper(p)
    if (cur.fov !== sent.fov) onFov(cur.fov as number)
    setShore(shoreFrom(cur))
    last.current = { o: JSON.stringify(o), p: JSON.stringify(p), fov: cur.fov as number }
    // Only keys that changed in the panel go back: echoing the whole store could undo a change
    // the page made a moment ago that the panel hasn't caught up with yet.
    const s = live.current.shared
    const flat = sharedToFlat(s)
    const echoes = fromApp.current
    fromApp.current = new Set()
    const changed = was ? SHARED_KEYS.filter((k) => !echoes.has(k) && !same(cur[k], was[k]) && !same(cur[k], flat[k])) : []
    if (changed.length) setShared(flatToShared({ ...flat, ...Object.fromEntries(changed.map((k) => [k, cur[k]])) }, s))
    const t = setTimeout(() => localStorage.setItem(STORAGE_KEY, presetJson(cur)), 300)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  // App (page controls, test hooks) → panel.
  useEffect(() => {
    const want = sharedToFlat(shared)
    const cur = live.current.v
    const diff: Flat = {}
    for (const k of SHARED_KEYS) if (!same(want[k], cur[k])) diff[k] = want[k]
    if (Object.keys(diff).length) {
      // Another base look chosen outside the panel: load its values too.
      if ('look' in diff) {
        importing.current = true
        Object.assign(diff, lookValues(diff.look as LookName))
      }
      Object.keys(diff).forEach((k) => fromApp.current.add(k))
      setRef.current(diff)
    }
  }, [shared])

  // Save to the repo file; the dot shows tuning that differs from it.
  const [fileJson, setFileJson] = useState(() => JSON.stringify(saveValues({ ...codeDefaults(), ...savedPreset.values })))
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const curJson = JSON.stringify(saveValues(v as Flat))
  const dirty = curJson !== fileJson
  async function save() {
    setSaveStatus('saving')
    try {
      const res = await fetch('/api/debug-preset', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ values: JSON.parse(curJson) }) })
      if (!res.ok) throw new Error((await res.json()).error)
      setFileJson(curJson)
      setSaveStatus('saved')
      setTimeout(() => setSaveStatus((s) => (s === 'saved' ? 'idle' : s)), 1500)
    } catch (e) {
      console.warn('Debug preset not saved:', e)
      setSaveStatus('error')
    }
  }
  const title = (
    <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
      <span>{tier ? `Tuning · ${tier}` : 'Tuning'}</span>
      <button
        type="button"
        title="Write every tuning value to src/demo/debug-preset.json (the panel's defaults)"
        // The title bar's drag captures the pointer, so the browser never fires `click` here:
        // save on release instead (and on click only for the keyboard, detail 0).
        onPointerDown={(e) => e.stopPropagation()}
        onPointerUp={(e) => {
          e.stopPropagation()
          if (e.button === 0) void save()
        }}
        onClick={(e) => {
          e.stopPropagation()
          if (e.detail === 0) void save()
        }}
        disabled={saveStatus === 'saving'}
        style={{
          padding: '1px 8px',
          borderRadius: 4,
          border: 'none',
          cursor: 'pointer',
          fontSize: 11,
          background: saveStatus === 'error' ? '#c0392b' : dirty ? '#007bff' : '#3a3d45',
          color: 'white',
        }}
      >
        {saveStatus === 'saving' ? 'Saving…' : saveStatus === 'saved' ? 'Saved' : saveStatus === 'error' ? 'Save failed' : dirty ? 'Save •' : 'Save'}
      </button>
    </span>
  )

  return (
    <>
      <PropsPanel />
      <Leva collapsed titleBar={{ title }} />
    </>
  )
}

/* ---------- Presets ---------- */

function codeDefaults(): Flat {
  return {
    ...lookValues('plans'),
    fov: DEFAULT_FOV,
    message: DEFAULT_MESSAGE,
    ...shoreFlat(DEFAULT_SHORE),
    ...Object.fromEntries(Object.entries(DEFAULT_PAPER).map(([k, val]) => [k === 'grain' ? 'paperGrain' : k, val])),
  }
}
const ALL_KEYS = new Set([...Object.keys(codeDefaults()), ...SHARED_KEYS, ...LOOK_KEYS])
/** Saved in the repo file: the tuning, not time / weather / mode (those follow the page). */
const SAVE_KEYS = [...ALL_KEYS].filter((k) => k === 'look' || !SHARED_KEYS.includes(k))

/** The code defaults with the repo preset on top. */
function defaults(): Flat {
  return { ...codeDefaults(), ...(parsePreset(JSON.stringify(savedPreset)) ?? {}) }
}
function saveValues(v: Flat): Flat {
  return Object.fromEntries(SAVE_KEYS.filter((k) => k in v).map((k) => [k, v[k]]))
}

function presetJson(v: Flat) {
  const values: Flat = {}
  for (const k of ALL_KEYS) if (k in v) values[k] = v[k]
  return JSON.stringify({ app: 'sauvagere-diorama', version: PRESET_VERSION, values }, null, 2)
}

/** Known keys only, with the type each one already has. */
function parsePreset(text: string): Flat | null {
  try {
    const data = JSON.parse(text) as { app?: string; values?: Flat }
    if (data.app !== 'sauvagere-diorama' || !data.values) return null
    const ref = { ...codeDefaults(), ...sharedToFlat({ look: 'plans', mode: 'diorama', roofOpen: false, quality: 'auto', autoRotate: false, playing: false, env: { manualTime: false, time: 0, manualWeather: false, type: 'clear', intensity: 0, wind: 0 } }) }
    const out: Flat = {}
    for (const [k, val] of Object.entries(data.values)) if (k in ref && typeof val === typeof ref[k]) out[k] = val
    return out
  } catch {
    return null
  }
}

function download(json: string) {
  const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }))
  const a = document.createElement('a')
  a.href = url
  a.download = `sauvagere-preset-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.json`
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function pickFile(onText: (text: string) => void) {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = 'application/json,.json'
  input.onchange = () => void input.files?.[0]?.text().then(onText)
  input.click()
}

/** Rendered frames per second (0 when idle: the scene renders on demand). */
function fpsSampler() {
  let lastF = 0
  let lastT = 0
  return () => {
    const h = (window as unknown as { __house?: { frames: number } }).__house
    const now = performance.now()
    if (!h) return 0
    const fps = lastT ? ((h.frames - lastF) * 1000) / (now - lastT) : 0
    lastF = h.frames
    lastT = now
    return Math.round(fps)
  }
}
