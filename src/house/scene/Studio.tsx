import { useEffect, useMemo, useRef } from 'react'
import { Color, Fog, Object3D, PMREMGenerator } from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import type { DirectionalLight } from 'three'
import { useThree } from '@react-three/fiber'
import { ContactShadows } from '@react-three/drei'
import { computeLayout } from '../config/layout'
import { houseConfig } from '../config/houseConfig'
import type { TierSettings } from './quality'

const L = computeLayout(houseConfig)
const FLOOR_Y = -L.base.thickness

/**
 * Studio set (PRD §6.1 `studio`): seamless floor that fades into the backdrop colour,
 * a soft key "sun", a hemisphere fill, and a contact shadow under the base plate.
 * M3 drives the sun and colours from the time of day.
 */
export function Studio({ background, tier }: { background: string; tier: TierSettings }) {
  const scene = useThree((s) => s.scene)
  const gl = useThree((s) => s.gl)
  const invalidate = useThree((s) => s.invalidate)
  const sun = useRef<DirectionalLight>(null)
  const target = useMemo(() => {
    const o = new Object3D()
    o.position.set(0, 60, 0)
    return o
  }, [])

  useEffect(() => {
    const c = new Color(background)
    scene.background = c
    scene.fog = new Fog(c, 1800, 4200)
    invalidate()
    return () => {
      scene.background = null
      scene.fog = null
    }
  }, [background, scene, invalidate])

  // Soft studio environment (procedural room, no files): gentle fill + highlights on bevels.
  useEffect(() => {
    if (!tier.envLight) return
    const pmrem = new PMREMGenerator(gl)
    const room = new RoomEnvironment()
    const env = pmrem.fromScene(room, 0.04).texture
    scene.environment = env
    scene.environmentIntensity = 0.3
    room.dispose()
    pmrem.dispose()
    invalidate()
    return () => {
      scene.environment = null
      env.dispose()
    }
  }, [tier.envLight, gl, scene, invalidate])

  // Shadow map size follows the quality tier.
  useEffect(() => {
    const l = sun.current
    if (!l) return
    l.shadow.mapSize.set(tier.shadowMapSize, tier.shadowMapSize)
    l.shadow.map?.dispose()
    l.shadow.map = null
    invalidate()
  }, [tier.shadowMapSize, invalidate])

  const r = 230 // tight shadow frustum around the model (mm)
  return (
    <>
      <hemisphereLight args={['#fffaf2', '#c9bdaf', tier.envLight ? 1.2 : 2.0]} />
      <primitive object={target} />
      <directionalLight
        ref={sun}
        position={[-420, 720, 560]}
        target={target}
        intensity={2.6}
        color="#fff4e6"
        castShadow
        shadow-camera-left={-r}
        shadow-camera-right={r}
        shadow-camera-top={r}
        shadow-camera-bottom={-r}
        shadow-camera-near={300}
        shadow-camera-far={1700}
        shadow-bias={-0.0004}
        shadow-normalBias={0.6}
        shadow-radius={4}
      />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, FLOOR_Y, 0]} receiveShadow>
        <circleGeometry args={[6000, 48]} />
        <meshStandardMaterial color={background} roughness={1} />
      </mesh>
      {tier.contactShadows && (
        <ContactShadows
          position={[0, FLOOR_Y + 0.3, 0]}
          scale={[L.base.width * 1.6, L.base.depth * 2.2]}
          resolution={256}
          far={40}
          blur={2.2}
          opacity={0.55}
          color="#3a2f28"
        />
      )}
    </>
  )
}
