import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { MathUtils, MOUSE, Spherical, TOUCH, Vector3 } from 'three'
import type { PerspectiveCamera } from 'three'
import { useFrame, useThree } from '@react-three/fiber'
import { OrbitControls } from '@react-three/drei'
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib'
import type { CameraShot } from '../types'
import type { SceneMode } from '../config/environment'
import { SHOTS, TARGET, fitDistance } from './shots'

export interface RigApi {
  setShot(shot: CameraShot, durationMs?: number): Promise<void>
  /** Current camera position around the target (to come back to it later). */
  save(): Spherical
  /** Eases back to a saved position. */
  restore(s: Spherical, durationMs?: number): Promise<void>
}

interface Props {
  initialShot: CameraShot
  autoRotate: boolean
  reducedMotion: boolean
  enabled: boolean
  /** Element that receives the wheel gate and keyboard controls. */
  container: HTMLElement | null
  apiRef: { current: RigApi | null }
  mode: SceneMode
  fov: number
}

interface Tween {
  from: Spherical
  to: Spherical
  t: number
  dur: number
  resolve: () => void
}

const target = new Vector3(...TARGET)
const tmp = new Vector3()
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2)

/**
 * Orbit camera (PRD §5.4): rotation + clamped polar angle and zoom, damping, no pan.
 * One finger orbits, two fingers pinch-zoom. Smooth transitions between named shots.
 */
export function CameraRig({ initialShot, autoRotate, reducedMotion, enabled, container, apiRef, mode, fov }: Props) {
  // Pinned to the perspective camera, so a temporary debug camera doesn't rebuild the controls.
  const get = useThree((s) => s.get)
  const [camera] = useState(() => get().camera as PerspectiveCamera)
  const size = useThree((s) => s.size)
  const invalidate = useThree((s) => s.invalidate)
  const controls = useRef<OrbitControlsImpl>(null)
  const tween = useRef<Tween | null>(null)
  const fit = fitDistance(size.width / Math.max(size.height, 1), mode, fov)
  const lastFit = useRef(fit)

  const shotSpherical = (shot: CameraShot) => {
    const s = SHOTS[shot]
    return new Spherical(fit * s.zoom, s.polar, s.azimuth)
  }

  // Initial placement.
  useLayoutEffect(() => {
    camera.position.setFromSpherical(shotSpherical(initialShot)).add(target)
    camera.lookAt(target)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Keep the model framed when the viewport changes shape (rotation, resize).
  useEffect(() => {
    const c = controls.current
    if (!c) return
    c.minDistance = fit * 0.45
    c.maxDistance = fit * 1.9
    if (lastFit.current !== fit) {
      tmp.copy(camera.position).sub(target).multiplyScalar(fit / lastFit.current)
      camera.position.copy(target).add(tmp)
      lastFit.current = fit
    }
    c.update()
    invalidate()
  }, [fit, camera, invalidate])

  // Imperative API.
  useEffect(() => {
    const go = (to: Spherical, durationMs: number) => {
      tween.current?.resolve()
      const from = new Spherical().setFromVector3(tmp.copy(camera.position).sub(target))
      // Shortest way round.
      while (to.theta - from.theta > Math.PI) to.theta -= Math.PI * 2
      while (to.theta - from.theta < -Math.PI) to.theta += Math.PI * 2
      return new Promise<void>((resolve) => {
        tween.current = { from, to, t: 0, dur: reducedMotion ? 0 : durationMs, resolve }
        invalidate()
      })
    }
    apiRef.current = {
      save: () => new Spherical().setFromVector3(tmp.copy(camera.position).sub(target)),
      restore: (s, durationMs = 1200) => go(s.clone(), durationMs),
      setShot(shot, durationMs = 1200) {
        return go(shotSpherical(shot), durationMs)
      },
    }
    return () => {
      apiRef.current = null
    }
  })

  useFrame((_, dt) => {
    const tw = tween.current
    if (!tw) return
    tw.t = tw.dur <= 0 ? 1 : Math.min(1, tw.t + (dt * 1000) / tw.dur)
    const e = ease(tw.t)
    const s = new Spherical(
      MathUtils.lerp(tw.from.radius, tw.to.radius, e),
      MathUtils.lerp(tw.from.phi, tw.to.phi, e),
      MathUtils.lerp(tw.from.theta, tw.to.theta, e),
    )
    camera.position.setFromSpherical(s).add(target)
    controls.current?.update()
    invalidate()
    if (tw.t >= 1) {
      tween.current = null
      tw.resolve()
    }
  })

  // Wheel gate: the page keeps scrolling over the canvas until the user engages with it
  // (click/tap inside), or uses ctrl+wheel / trackpad pinch. Plus arrow-key orbit.
  useEffect(() => {
    if (!container) return
    let engaged = false
    const onWheel = (e: WheelEvent) => {
      if (!engaged && !e.ctrlKey) e.stopPropagation()
    }
    const engage = () => (engaged = true)
    const release = () => (engaged = false)
    const onKey = (e: KeyboardEvent) => {
      const step = MathUtils.degToRad(8)
      const s = new Spherical().setFromVector3(tmp.copy(camera.position).sub(target))
      if (e.key === 'ArrowLeft') s.theta -= step
      else if (e.key === 'ArrowRight') s.theta += step
      else if (e.key === 'ArrowUp') s.phi -= step
      else if (e.key === 'ArrowDown') s.phi += step
      else if (e.key === '+' || e.key === '=') s.radius *= 0.9
      else if (e.key === '-') s.radius *= 1.1
      else return
      e.preventDefault()
      const c = controls.current
      if (c) {
        s.phi = MathUtils.clamp(s.phi, c.minPolarAngle, c.maxPolarAngle)
        s.radius = MathUtils.clamp(s.radius, c.minDistance, c.maxDistance)
      }
      camera.position.setFromSpherical(s).add(target)
      c?.update()
      invalidate()
    }
    container.addEventListener('wheel', onWheel, { capture: true })
    container.addEventListener('pointerdown', engage)
    container.addEventListener('pointerleave', release)
    container.addEventListener('keydown', onKey)
    return () => {
      container.removeEventListener('wheel', onWheel, { capture: true })
      container.removeEventListener('pointerdown', engage)
      container.removeEventListener('pointerleave', release)
      container.removeEventListener('keydown', onKey)
    }
  }, [container, camera, invalidate])

  return (
    <OrbitControls
      ref={controls}
      camera={camera}
      makeDefault
      enabled={enabled}
      target={TARGET}
      enablePan={false}
      enableDamping
      dampingFactor={0.08}
      rotateSpeed={0.6}
      zoomSpeed={0.8}
      minPolarAngle={0.12}
      maxPolarAngle={Math.PI / 2 - 0.05}
      autoRotate={autoRotate && !reducedMotion}
      autoRotateSpeed={0.6}
      mouseButtons={{ LEFT: MOUSE.ROTATE, MIDDLE: MOUSE.DOLLY, RIGHT: MOUSE.ROTATE }}
      touches={{ ONE: TOUCH.ROTATE, TWO: TOUCH.DOLLY_ROTATE }}
      onStart={() => {
        // A user gesture cancels a running shot transition.
        tween.current?.resolve()
        tween.current = null
      }}
    />
  )
}
