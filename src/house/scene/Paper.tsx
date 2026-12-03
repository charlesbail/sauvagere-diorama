import { useEffect, useMemo, useRef } from 'react'
import { BufferAttribute, BufferGeometry, CanvasTexture, Color, DoubleSide, MeshStandardMaterial } from 'three'
import type { IUniform, Mesh, Object3D } from 'three'
import { useFrame, useThree } from '@react-three/fiber'
import { houseConfig } from '../config/houseConfig'
import type { PaperParams, PrintOptions } from '../config/paper'
import type { SceneMode } from '../config/environment'
import type { CameraView, RigApi } from './CameraRig'
import { FLOOR_Y, L, insideIsland, onBase } from './env/ground'

/*
 * Paper-ticket animation (PRD §7): a thermal-paper strip pushes out of the back slot, the
 * message prints line by line as it emerges, the strip droops under its own weight and lies
 * on whatever it touches. The ticket then stays where it is until the next one (or clearTicket).
 * While it prints, the camera closes in on the slot, then goes back to where it was.
 *
 * The strip's centreline is integrated on the CPU each frame (bending + curl + ground contact)
 * in the slot's vertical plane; the text is a canvas ink mask revealed by a shader.
 *
 * Orientation: the printer prints the message last line first, so the ticket reads upright
 * from behind the house while it hangs, header at the slot.
 */

export interface PrintApi {
  print(text: string, opts?: PrintOptions): Promise<void>
  setPaused(paused: boolean): void
  clear(): void
  /** Debug / tests: where the animation is. */
  state(): { phase: string; fed: number; total: number; queued: number; paused: boolean }
}

const N = 160 // segments along the strip
const PX = 10 // canvas pixels per mm

// Slot, in world space: the back facade's local x runs towards world -x from body.x1.
const SLOT_X = L.body.x1 - (houseConfig.slot.x0 + houseConfig.slot.x1) / 2
const SLOT_Y = houseConfig.slot.y0 + 1.5 // paper rides on the lower lip
const WALL_Z = L.body.z0 // outer face of the back wall; "out" is -z

type Phase = 'idle' | 'preroll' | 'feed' | 'hold' | 'return' | 'done'

/** Close-up while printing: from behind, a little to the side, looking down at the slot. */
const CLOSE_UP = { azimuth: (212 * Math.PI) / 180, polar: (66 * Math.PI) / 180 }

interface Job {
  text: string
  /** Per-call overrides; everything else follows the live defaults (GUI). */
  opts: PrintOptions
  resolve: () => void
}

/** What the strip rests on along the slot's line: the base, then the island or studio floor. */
function groundAt(x: number, z: number, mode: SceneMode): number {
  if (onBase(x, z)) return 0
  if (mode === 'diorama' && !insideIsland(x, z)) return -1e4
  return FLOOR_Y
}

/* ---------- Text layout → ink mask ---------- */

function wrap(text: string, cols: number): string[] {
  const out: string[] = []
  for (const para of text.split('\n')) {
    let line = ''
    for (const word of para.split(/\s+/).filter(Boolean)) {
      if (!line) line = word
      else if (line.length + 1 + word.length <= cols) line += ' ' + word
      else {
        out.push(line)
        line = word
      }
      while (line.length > cols) {
        out.push(line.slice(0, cols))
        line = line.slice(cols)
      }
    }
    out.push(line)
  }
  return out
}

const FONT = 'ui-monospace, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace'

/** Draws the receipt (white paper, black ink) and returns it with its length in mm. */
function layoutTicket(text: string, p: PaperParams) {
  const w = Math.round(p.paperWidth * PX)
  const fontPx = p.fontSize * PX
  const lineH = p.fontSize * 1.45 // mm
  const margin = 4 // mm
  const cols = Math.max(8, Math.floor((p.paperWidth - 2 * margin) / (p.fontSize * 0.6)))
  const when = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', dateStyle: 'medium', timeStyle: 'short' }).format(new Date())
  const dash = '-'.repeat(cols)
  const lines: { s: string; center?: boolean; bold?: boolean }[] = [
    { s: 'LA SAUVAGÈRE', center: true, bold: true },
    { s: when, center: true },
    { s: dash },
    ...wrap(text, cols).map((s) => ({ s })),
    { s: dash },
    { s: '♥', center: true },
  ]
  const top = 7
  const bottom = 12
  const textLen = top + lines.length * lineH + bottom
  const len = Math.max(textLen, p.paperLength || 0)
  const h = Math.min(8192, Math.round(len * PX))
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, w, h)
  ctx.textBaseline = 'top'
  lines.forEach((l, i) => {
    ctx.font = `${l.bold ? 800 : 600} ${fontPx}px ${FONT}`
    // Thermal heads print slightly unevenly from line to line.
    ctx.fillStyle = `rgba(0,0,0,${0.82 + ((i * 37) % 11) / 60})`
    const y = (top + i * lineH) * PX
    const x = l.center ? (w - ctx.measureText(l.s).width) / 2 : margin * PX
    ctx.fillText(l.s, x, y)
  })
  return { canvas, len: h / PX, lineH }
}

/* ---------- Material: paper colour + ink mask revealed up to the print head ---------- */

function createPaperMaterial() {
  const uni = {
    uInkMap: { value: null } as IUniform<CanvasTexture | null>,
    uInk: { value: new Color() } as IUniform<Color>,
    uPrinted: { value: 0 } as IUniform<number>,
    uTexLen: { value: 1 } as IUniform<number>,
    uGrain: { value: 0.5 } as IUniform<number>,
  }
  const m = new MeshStandardMaterial({ roughness: 0.62, metalness: 0, side: DoubleSide })
  m.defines = { USE_UV: '' }
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uni)
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
        uniform sampler2D uInkMap;
        uniform vec3 uInk;
        uniform float uPrinted;
        uniform float uTexLen;
        uniform float uGrain;
        float pHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }`,
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `#include <color_fragment>
        {
          float d = vUv.y * uTexLen; // mm from the leading edge
          float speck = pHash(floor(vec2(vUv.x * 580.0, d * 10.0)));
          float ink = 0.0;
          if (gl_FrontFacing && vUv.y <= 1.0) ink = 1.0 - texture2D(uInkMap, vec2(vUv.x, 1.0 - vUv.y)).r;
          ink *= step(d, uPrinted);
          ink *= 1.0 - uGrain * 0.45 * speck;
          diffuseColor.rgb = mix(diffuseColor.rgb, uInk, clamp(ink, 0.0, 1.0));
          diffuseColor.rgb *= 1.0 - uGrain * 0.05 * (speck - 0.5);
        }`,
      )
  }
  m.customProgramCacheKey = () => 'ticket'
  return { m, uni }
}

/* ---------- Strip shape ---------- */

const pts = new Float32Array((N + 1) * 2) // (u = out from the wall, v = height) per sample

/**
 * Hanging strip of length `len` (mm out of the wall) with its root at the slot.
 * Bending: the moment at s grows with the paper beyond it, (len - s)²; curl lifts the free end.
 */
function hangingShape(len: number, p: PaperParams, mode: SceneMode) {
  const ds = len / N
  const k = 1.1e-5 / (0.18 + 1.6 * p.stiffness)
  // Paper can't fold sharply: the tightest bend it takes.
  const maxBend = ds / (5 + 25 * p.stiffness)
  let u = 0
  let v = SLOT_Y
  let th = 0 // angle below horizontal
  for (let i = 0; i <= N; i++) {
    pts[i * 2] = u
    pts[i * 2 + 1] = v
    const s = i * ds
    const rem = len - s
    // Gravity's moment shrinks as the strip turns vertical (cos θ); roll memory curls the end up.
    const bend = (k * rem * rem * 0.5 * Math.max(Math.cos(th), 0.15) - p.curl * 0.014 * (s / Math.max(len, 1))) * ds
    th += Math.min(Math.max(bend, -maxBend), maxBend)
    th = Math.min(Math.max(th, -0.6), Math.PI / 2)
    let nu = u + Math.cos(th) * ds
    let nv = v - Math.sin(th) * ds
    const g = groundAt(SLOT_X, WALL_Z - nu, mode) 
    if (nv <= g + 0.35) {
      // Lies on what it touches and keeps going outwards.
      nv = g + 0.35
      if (v <= g + 0.4) {
        nu = u + ds
        th = 0
      } else th = Math.min(th, 0.25)
    }
    u = nu
    v = nv
  }
}

export function Paper({
  mode,
  defaults,
  rigRef,
  apiRef,
  reducedMotion,
}: {
  mode: SceneMode
  defaults: PaperParams
  rigRef: { current: RigApi | null }
  apiRef: { current: PrintApi | null }
  reducedMotion: boolean
}) {
  const scene = useThree((s) => s.scene)
  const mesh = useRef<Mesh>(null)
  const defaultsRef = useRef(defaults)
  defaultsRef.current = defaults

  const geo = useMemo(() => {
    const g = new BufferGeometry()
    g.setAttribute('position', new BufferAttribute(new Float32Array((N + 1) * 2 * 3), 3))
    g.setAttribute('normal', new BufferAttribute(new Float32Array((N + 1) * 2 * 3), 3))
    g.setAttribute('uv', new BufferAttribute(new Float32Array((N + 1) * 2 * 2), 2))
    const idx: number[] = []
    for (let i = 0; i < N; i++) {
      const a = i * 2
      idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3)
    }
    g.setIndex(idx)
    return g
  }, [])
  const mat = useMemo(() => createPaperMaterial(), [])
  useEffect(
    () => () => {
      geo.dispose()
      mat.m.dispose()
      mat.uni.uInkMap.value?.dispose()
    },
    [geo, mat],
  )

  // Animation state (mutable, read in useFrame).
  const st = useRef({
    queue: [] as Job[],
    job: null as Job | null,
    phase: 'idle' as Phase,
    t: 0, // seconds in the current phase
    paused: false,
    fed: 0, // mm out of the slot
    total: 0, // mm to feed
    lineH: 4,
    camera: null as CameraView | null,
    waiting: false, // camera move in progress
    visible: false,
    house: null as Object3D | null,
  })

  useEffect(() => {
    const s = st.current
    apiRef.current = {
      print(text, opts) {
        return new Promise<void>((resolve) => {
          s.queue.push({ text, opts: opts ?? {}, resolve })
        })
      },
      setPaused(paused) {
        s.paused = paused
      },
      state: () => ({ phase: s.job ? s.phase : 'idle', fed: s.fed, total: s.total, queued: s.queue.length, paused: s.paused }),
      clear() {
        s.job?.resolve()
        if (s.camera && s.job) rigRef.current?.restore(s.camera, 0)
        s.job = null
        s.phase = 'idle'
        s.visible = false
        if (s.house) s.house.position.set(0, 0, 0)
      },
    }
    return () => {
      apiRef.current = null
    }
  }, [apiRef, rigRef])

  const start = (job: Job) => {
    const s = st.current
    const p = { ...defaultsRef.current, ...job.opts }
    const { canvas, len, lineH } = layoutTicket(job.text, p)
    const tex = new CanvasTexture(canvas)
    tex.flipY = false
    tex.anisotropy = 8
    mat.uni.uInkMap.value?.dispose()
    mat.uni.uInkMap.value = tex
    mat.uni.uTexLen.value = len
    s.job = job
    s.total = len
    s.lineH = lineH
    s.fed = 0
    s.t = 0
    s.visible = true
    s.house = scene.getObjectByName('house') ?? null
    s.phase = 'preroll'
    s.waiting = false
    if (p.cameraFollow && rigRef.current) {
      s.camera = rigRef.current.save()
      s.waiting = true
      // Frame the slot and where the strip will hang (longer tickets reach further down).
      const drop = Math.min(len * 0.75, SLOT_Y)
      const half = { w: 52, h: Math.max(42, drop / 2 + 22) }
      rigRef.current
        .closeUp([SLOT_X, SLOT_Y - drop / 2 + 6, WALL_Z - 18], half, CLOSE_UP, reducedMotion ? 0 : 1300)
        .then(() => (s.waiting = false))
    } else s.camera = null
  }

  useFrame((state, rawDt) => {
    const s = st.current
    if (!s.job && s.queue.length) start(s.queue.shift()!)
    const job = s.job
    const m = mesh.current
    if (m) m.visible = s.visible
    if (!job || !m) return
    const p: PaperParams = { ...defaultsRef.current, ...job.opts }
    const dt = s.paused ? 0 : Math.min(rawDt, 0.05)
    s.t += dt
    state.invalidate() // animating: keep frames coming

    const speed = reducedMotion ? 4 : 1
    switch (s.phase) {
      case 'preroll':
        if (!s.waiting && s.t > 0.25) next(s, 'feed')
        break
      case 'feed': {
        if (p.stepped) {
          // A quick push of one line, then a pause, like a thermal printer.
          const push = s.lineH / (p.feedSpeed * 3)
          const period = push + p.stepInterval
          const k = Math.floor(s.t * speed / period)
          const ph = Math.min(((s.t * speed) % period) / push, 1)
          s.fed = Math.min((k + ph * ph * (3 - 2 * ph)) * s.lineH, s.total)
        } else s.fed = Math.min(s.t * speed * p.feedSpeed, s.total)
        // Printer hum.
        if (s.house && !reducedMotion) {
          const a = p.shakeAmount
          s.house.position.set(Math.sin(s.t * 190) * a * 0.6, Math.sin(s.t * 263) * a * 0.3, Math.sin(s.t * 151) * a * 0.5)
        }
        if (s.fed >= s.total) {
          s.house?.position.set(0, 0, 0)
          next(s, 'hold')
        }
        break
      }
      case 'hold':
        // A moment to read it up close, then the camera goes back. The ticket stays.
        if (s.t > (reducedMotion ? 0.4 : 1.6)) {
          next(s, 'return')
          if (s.camera && rigRef.current) {
            s.waiting = true
            rigRef.current.restore(s.camera, reducedMotion ? 0 : 1200).then(() => (s.waiting = false))
          }
        }
        break
      case 'return':
        if (!s.waiting) {
          next(s, 'done')
          s.job = null
          job.resolve()
        }
        break
    }

    // Shape for this frame.
    const len = Math.max(s.fed, 0.01)
    hangingShape(len, p, mode)
    writeStrip(geo, len, p.paperWidth, s.total)

    mat.m.color.set(p.paperColor)
    mat.uni.uInk.value.set(p.inkColor)
    mat.uni.uGrain.value = p.grain
    mat.uni.uPrinted.value = s.fed + 0.5
  })

  return <mesh ref={mesh} geometry={geo} material={mat.m} castShadow receiveShadow visible={false} frustumCulled={false} renderOrder={2} />
}

function next(s: { phase: Phase; t: number }, phase: Phase) {
  s.phase = phase
  s.t = 0
}

/** Centreline (pts) → two rows of vertices across the width, with normals and uvs. */
function writeStrip(g: BufferGeometry, len: number, width: number, texLen: number) {
  const pos = g.getAttribute('position') as BufferAttribute
  const nor = g.getAttribute('normal') as BufferAttribute
  const uv = g.getAttribute('uv') as BufferAttribute
  const hw = width / 2
  for (let i = 0; i <= N; i++) {
    const u = pts[i * 2]
    const v = pts[i * 2 + 1]
    const j = Math.min(i + 1, N)
    const h = Math.max(i - 1, 0)
    let du = pts[j * 2] - pts[h * 2]
    let dv = pts[j * 2 + 1] - pts[h * 2 + 1]
    const l = Math.hypot(du, dv) || 1
    du /= l
    dv /= l
    const z = WALL_Z - u
    const d = len - (i / N) * len // mm from the leading edge
    // Reading side up; text runs from the leading edge back to the slot.
    pos.setXYZ(i * 2, SLOT_X + hw, v, z)
    pos.setXYZ(i * 2 + 1, SLOT_X - hw, v, z)
    nor.setXYZ(i * 2, 0, du, dv)
    nor.setXYZ(i * 2 + 1, 0, du, dv)
    uv.setXY(i * 2, 0, d / texLen)
    uv.setXY(i * 2 + 1, 1, d / texLen)
  }
  pos.needsUpdate = true
  nor.needsUpdate = true
  uv.needsUpdate = true
}
