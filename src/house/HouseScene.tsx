'use client'

import { useEffect, useImperativeHandle, useRef, useState } from 'react'
import type { Ref } from 'react'
import dynamic from 'next/dynamic'
import type { RigApi } from './scene/CameraRig'
import type { HouseHandle, HouseSceneProps } from './types'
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
  ...rest
}: HouseSceneProps & { ref?: Ref<HouseHandle> }) {
  const [ready, setReady] = useState(false)
  const [contextLost, setContextLost] = useState(false)
  const [urlDebug, setUrlDebug] = useState(false)
  const rigRef = useRef<RigApi | null>(null)
  const invalidateRef = useRef<(() => void) | null>(null)

  useEffect(() => setUrlDebug(new URLSearchParams(window.location.search).has('debug')), [])

  useImperativeHandle(
    ref,
    () => ({
      setCameraShot: (shot, opts) => rigRef.current?.setShot(shot, opts?.durationMs) ?? Promise.resolve(),
      invalidate: () => invalidateRef.current?.(),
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
        debug={debug ?? urlDebug}
        rigRef={rigRef}
        invalidateRef={invalidateRef}
        onContextLost={setContextLost}
        onReady={() => {
          setReady(true)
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
