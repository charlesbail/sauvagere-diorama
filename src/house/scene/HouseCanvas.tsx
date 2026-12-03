'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { NeutralToneMapping, PCFShadowMap } from 'three'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { OrthographicCamera } from '@react-three/drei'
import { resolveLook } from '../config/looks'
import type { CameraShot, HouseSceneProps, QualityTier } from '../types'
import { CameraRig, type RigApi } from './CameraRig'
import { House } from './House'
import { LOWER, TIERS, detectTier } from './quality'
import { FOV } from './shots'
import { Studio } from './Studio'
import { PostFX } from './PostFX'

export interface HouseCanvasProps extends Omit<HouseSceneProps, 'className' | 'posterSrc' | 'ariaLabel'> {
  rigRef: { current: RigApi | null }
  invalidateRef: { current: (() => void) | null }
  /** Called when the GPU context is lost (true) or restored (false), so the shell can show the poster. */
  onContextLost?: (lost: boolean) => void
}

/** Heavy chunk: three.js + R3F. Only ever loaded through a dynamic import. */
export default function HouseCanvas({
  look = 'plans',
  overrides,
  quality = 'auto',
  roofOpen = false,
  initialShot = 'three-quarter',
  autoRotate = false,
  debug = false,
  onReady,
  onQualityChange,
  onContextLost,
  rigRef,
  invalidateRef,
}: HouseCanvasProps) {
  const wrap = useRef<HTMLDivElement>(null)
  const [container, setContainer] = useState<HTMLDivElement | null>(null)
  const reducedMotion = usePrefersReducedMotion()
  const visible = useOnScreen(wrap)

  // Quality: explicit setting wins; 'auto' starts from detection and can step down at runtime.
  const [autoTier, setAutoTier] = useState<QualityTier>(() => detectTier())
  const tier: QualityTier = quality === 'auto' ? autoTier : quality
  const settings = TIERS[tier]
  useEffect(() => onQualityChange?.(tier), [tier, onQualityChange])

  const [elevation, setElevation] = useState<Elevation | null>(null)
  const resolved = useMemo(() => resolveLook(look, overrides), [look, overrides])

  useEffect(() => setContainer(wrap.current), [])

  return (
    <div ref={wrap} tabIndex={0} style={{ position: 'absolute', inset: 0, outline: 'none' }}>
      <Canvas
        frameloop={visible ? 'demand' : 'never'}
        dpr={[1, settings.dpr]}
        shadows={{ enabled: true, type: PCFShadowMap }}
        camera={{ fov: FOV, near: 20, far: 8000 }}
        // Anti-aliasing and tone mapping happen in the post chain (PostFX).
        gl={{ antialias: false, powerPreference: 'high-performance', toneMapping: NeutralToneMapping, toneMappingExposure: resolved.exposure }}
        aria-hidden
      >
        <Studio background={resolved.background} tier={settings} />
        <House look={resolved} roofOpen={roofOpen} reducedMotion={reducedMotion} detail={settings.woodDetail} />
        {/* Elevations (debug) compare flat renders with the plans: no post there. */}
        {!elevation && <PostFX tier={settings} post={resolved.post} />}
        <CameraRig
          initialShot={initialShot}
          autoRotate={autoRotate}
          reducedMotion={reducedMotion}
          enabled={!elevation}
          container={container}
          apiRef={rigRef}
        />
        {elevation && <ElevationCamera {...elevation} />}
        <Runtime
          visible={visible}
          onReady={onReady}
          onContextLost={onContextLost}
          invalidateRef={invalidateRef}
          onSlow={quality === 'auto' ? () => setAutoTier((t) => LOWER[t]) : undefined}
          debug={debug}
          setElevation={setElevation}
          rigRef={rigRef}
        />
      </Canvas>
    </div>
  )
}

/* ---------- Runtime: first frame, context loss, fps guard, debug hooks ---------- */

interface RuntimeProps {
  visible: boolean
  onReady?: () => void
  onContextLost?: (lost: boolean) => void
  invalidateRef: { current: (() => void) | null }
  onSlow?: () => void
  debug: boolean
  setElevation: (e: Elevation | null) => void
  rigRef: { current: RigApi | null }
}

function Runtime({ visible, onReady, onContextLost, invalidateRef, onSlow, debug, setElevation, rigRef }: RuntimeProps) {
  const gl = useThree((s) => s.gl)
  const scene = useThree((s) => s.scene)
  const invalidate = useThree((s) => s.invalidate)
  const ready = useRef(false)
  const frames = useRef(0)
  const fps = useRef({ last: 0, sum: 0, n: 0 })

  useEffect(() => {
    invalidateRef.current = invalidate
    return () => {
      invalidateRef.current = null
    }
  }, [invalidate, invalidateRef])

  // Coming back on screen: draw once.
  useEffect(() => {
    if (visible) invalidate()
  }, [visible, invalidate])

  // three.js already calls preventDefault on context loss so the browser can restore it.
  useEffect(() => {
    const el = gl.domElement
    const lost = () => onContextLost?.(true)
    const restored = () => {
      onContextLost?.(false)
      invalidate()
    }
    el.addEventListener('webglcontextlost', lost)
    el.addEventListener('webglcontextrestored', restored)
    return () => {
      el.removeEventListener('webglcontextlost', lost)
      el.removeEventListener('webglcontextrestored', restored)
    }
  }, [gl, invalidate, onContextLost])

  useFrame(() => {
    frames.current++
    if (!ready.current) {
      ready.current = true
      // Wait for the frame to reach the screen before hiding the poster.
      requestAnimationFrame(() => onReady?.())
    }
    // Fps guard: only consecutive frames count (the loop idles when nothing moves).
    const now = performance.now()
    const f = fps.current
    const d = now - f.last
    f.last = now
    if (!onSlow || d > 100) return
    f.sum += d
    f.n++
    if (f.n >= 90) {
      const avg = 1000 / (f.sum / f.n)
      f.sum = 0
      f.n = 0
      if (avg < 45) onSlow()
    }
  })

  useEffect(() => {
    if (!debug) return
    const w = window as unknown as { __house?: unknown }
    w.__house = {
      gl,
      scene,
      invalidate,
      get frames() {
        return frames.current
      },
      setElevation,
      setShot: (s: CameraShot, ms?: number) => rigRef.current?.setShot(s, ms),
    }
    return () => {
      delete w.__house
    }
  }, [debug, gl, scene, invalidate, setElevation, rigRef])

  return null
}

/* ---------- Debug: orthographic elevations for comparing with the plans ---------- */

export interface Elevation {
  view: 'front' | 'back' | 'left' | 'right'
  /** Pixels per mm. */
  zoom: number
  /** Facade-plane point at the viewport centre: [along the viewer's right, height]. */
  center: [number, number]
}

function ElevationCamera({ view, zoom, center }: Elevation) {
  const scene = useThree((s) => s.scene)
  const invalidate = useThree((s) => s.invalidate)
  const [h, v] = center
  const D = 3000
  const pos = useMemo<[number, number, number]>(() => {
    if (view === 'front') return [h, v, D]
    if (view === 'back') return [-h, v, -D]
    if (view === 'left') return [-D, v, h]
    return [D, v, -h]
  }, [view, h, v])
  const look = useMemo<[number, number, number]>(() => {
    if (view === 'front') return [h, v, 0]
    if (view === 'back') return [-h, v, 0]
    if (view === 'left') return [0, v, h]
    return [0, v, -h]
  }, [view, h, v])

  useEffect(() => {
    const fog = scene.fog
    scene.fog = null
    invalidate()
    return () => {
      scene.fog = fog
      invalidate()
    }
  }, [scene, invalidate])

  return (
    <OrthographicCamera
      makeDefault
      position={pos}
      zoom={zoom}
      near={10}
      far={8000}
      onUpdate={(c) => {
        c.lookAt(...look)
        c.updateProjectionMatrix()
      }}
    />
  )
}

/* ---------- Hooks ---------- */

function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(false)
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    const update = () => setReduced(mq.matches)
    update()
    mq.addEventListener('change', update)
    return () => mq.removeEventListener('change', update)
  }, [])
  return reduced
}

/** True while the tab is visible AND the element intersects the viewport. */
function useOnScreen(ref: { current: HTMLElement | null }) {
  const [inView, setInView] = useState(true)
  const [pageVisible, setPageVisible] = useState(true)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const io = new IntersectionObserver(([e]) => setInView(e.isIntersecting), { threshold: 0 })
    io.observe(el)
    const onVis = () => setPageVisible(document.visibilityState === 'visible')
    onVis()
    document.addEventListener('visibilitychange', onVis)
    return () => {
      io.disconnect()
      document.removeEventListener('visibilitychange', onVis)
    }
  }, [ref])
  return inView && pageVisible
}
