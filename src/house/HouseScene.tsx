'use client'

import { useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import type { Ref } from 'react'
import dynamic from 'next/dynamic'
import type { RigApi } from './scene/CameraRig'
import type { PrintApi } from './scene/Paper'
import type { Conditions, HouseHandle, HouseSceneProps, PrintOptions } from './types'
import { dateAtLocalHours } from './config/environment'
import { useLiveConditions } from './live'
import poster from './assets/poster.jpg'

/*
 * Light shell: no three.js in here. The 3D chunk (three + R3F + scene) is fetched with a
 * dynamic import after this component mounts, while a static poster holds the space.
 */
const HouseCanvas = dynamic(() => import('./scene/HouseCanvas'), { ssr: false })

const DEFAULT_LABEL =
  'La Sauvagère: 3D view of a small wooden house with a navy roof, a white tower and coloured windows. Drag to turn it, pinch to zoom.'

export function HouseScene({
  ref,
  className,
  posterSrc,
  ariaLabel = DEFAULT_LABEL,
  debug,
  onReady,
  time,
  weather,
  live = true,
  onConditions,
  ...rest
}: HouseSceneProps & { ref?: Ref<HouseHandle> }) {
  // Live data runs here, in the light shell: it works before (and without) the 3D chunk.
  const liveNow = useLiveConditions({ weather: live && !weather })
  // Keyed on values, not object identity: inline `weather={{...}}` props must not loop.
  const timeKey = time instanceof Date ? time.getTime() : time
  const { type: wType, intensity: wInt, wind: wWind, snowAccumulation: wSnow } = weather ?? {}
  const conditions = useMemo<Conditions>(() => {
    const date =
      timeKey === undefined ? liveNow.date : time instanceof Date ? new Date(timeKey) : dateAtLocalHours(timeKey, liveNow.date)
    if (wType) return { date, weather: { type: wType, intensity: wInt ?? 1, wind: wWind, snowAccumulation: wSnow }, source: 'manual' }
    return { ...liveNow, date }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `time` is read through timeKey
  }, [timeKey, wType, wInt, wWind, wSnow, liveNow])
  useEffect(() => onConditions?.(conditions), [conditions, onConditions])

  const [ready, setReady] = useState(false)
  const [contextLost, setContextLost] = useState(false)
  const [urlDebug, setUrlDebug] = useState(false)
  const rigRef = useRef<RigApi | null>(null)
  const invalidateRef = useRef<(() => void) | null>(null)
  const printRef = useRef<PrintApi | null>(null)
  // Prints asked for before the 3D chunk is up wait here, then play in order.
  const pending = useRef<{ text: string; opts?: PrintOptions; resolve: () => void }[]>([])
  const flushPrints = () => {
    const api = printRef.current
    if (!api) return
    for (const job of pending.current.splice(0)) api.print(job.text, job.opts).then(job.resolve)
  }

  useEffect(() => setUrlDebug(new URLSearchParams(window.location.search).has('debug')), [])

  useImperativeHandle(
    ref,
    () => ({
      setCameraShot: (shot, opts) => rigRef.current?.setShot(shot, opts?.durationMs) ?? Promise.resolve(),
      invalidate: () => invalidateRef.current?.(),
      printMessage: (text, opts) =>
        printRef.current
          ? printRef.current.print(text, opts)
          : new Promise<void>((resolve) => pending.current.push({ text, opts, resolve })),
      setPrintPaused: (paused) => printRef.current?.setPaused(paused),
      clearTicket: () => {
        printRef.current?.clear()
        for (const job of pending.current.splice(0)) job.resolve()
      },
    }),
    [],
  )

  const showPoster = !ready || contextLost

  return (
    <div
      className={className}
      role="img"
      aria-label={ariaLabel}
      style={{ position: 'relative', overflow: 'hidden', touchAction: 'pan-y' }}
    >
      <HouseCanvas
        {...rest}
        conditions={conditions}
        debug={debug ?? urlDebug}
        rigRef={rigRef}
        printRef={printRef}
        invalidateRef={invalidateRef}
        onContextLost={setContextLost}
        onReady={() => {
          setReady(true)
          flushPrints()
          onReady?.()
        }}
      />
      {/* eslint-disable-next-line @next/next/no-img-element -- static local poster, no optimisation needed */}
      <img
        src={posterSrc ?? poster.src}
        alt=""
        aria-hidden
        draggable={false}
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          objectFit: 'cover',
          pointerEvents: 'none',
          opacity: showPoster ? 1 : 0,
          transition: 'opacity 450ms ease',
        }}
      />
    </div>
  )
}
