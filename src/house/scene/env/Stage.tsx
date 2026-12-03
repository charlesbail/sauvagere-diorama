import { useEffect, useMemo, useRef } from 'react'
import { BufferGeometry, Color, Float32BufferAttribute, Fog, Object3D, PMREMGenerator, ShaderMaterial } from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import type { DirectionalLight, HemisphereLight, MeshStandardMaterial } from 'three'
import { useFrame, useThree } from '@react-three/fiber'
import { ContactShadows } from '@react-three/drei'
import type { SceneMode } from '../../config/environment'
import type { TierSettings } from '../quality'
import { createWoodMaterial, setFinish } from '../woodMaterial'
import type { EnvController } from './controller'
import { FLOOR_Y, L } from './ground'

const LIGHT_DIST = 900
/** Shadow frustum half-size around the set (mm). */
const SHADOW_R = { studio: 230, diorama: 400 } as const

/**
 * The set (PRD §6.1/6.2): backdrop gradient, sun or moon with soft shadows, hemisphere fill,
 * studio environment light, fog, and in the studio a seamless floor with a contact shadow.
 * Everything follows the EnvController each frame (time of day, weather, lightning).
 */
export function Stage({ env, tier, detail, mode }: { env: EnvController; tier: TierSettings; detail: 0 | 1; mode: SceneMode }) {
  const scene = useThree((s) => s.scene)
  const gl = useThree((s) => s.gl)
  const invalidate = useThree((s) => s.invalidate)
  const sun = useRef<DirectionalLight>(null)
  const hemi = useRef<HemisphereLight>(null)
  const target = useMemo(() => {
    const o = new Object3D()
    o.position.set(0, 50, 0)
    return o
  }, [])

  const backdrop = useMemo(() => {
    const g = new BufferGeometry()
    // One triangle covering the screen, drawn first at the far plane.
    g.setAttribute('position', new Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3))
    const m = new ShaderMaterial({
      uniforms: { uTop: { value: new Color() }, uBottom: { value: new Color() } },
      vertexShader: /* glsl */ `
        varying float vY;
        void main() {
          vY = position.y * 0.5 + 0.5;
          gl_Position = vec4(position.xy, 1.0, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uTop;
        uniform vec3 uBottom;
        varying float vY;
        void main() {
          gl_FragColor = vec4(mix(uBottom, uTop, smoothstep(0.1, 1.0, vY)), 1.0);
          #include <colorspace_fragment>
        }`,
      depthWrite: false,
      depthTest: false,
      fog: false,
    })
    return { g, m }
  }, [])

  const floorMat = useMemo(() => {
    const m = createWoodMaterial(env.uniforms, detail)
    setFinish(m, 'plastic')
    m.roughness = 1
    return m
  }, [env.uniforms, detail])

  useEffect(
    () => () => {
      backdrop.g.dispose()
      backdrop.m.dispose()
    },
    [backdrop],
  )
  useEffect(() => () => floorMat.dispose(), [floorMat])

  useEffect(() => {
    scene.fog = new Fog(0xffffff, 1800, 4200)
    return () => {
      scene.fog = null
    }
  }, [scene])

  // Soft studio environment (procedural room, no files): gentle fill + highlights on bevels.
  useEffect(() => {
    if (!tier.envLight) return
    const pmrem = new PMREMGenerator(gl)
    const room = new RoomEnvironment()
    const tex = pmrem.fromScene(room, 0.04).texture
    scene.environment = tex
    room.dispose()
    pmrem.dispose()
    invalidate()
    return () => {
      scene.environment = null
      tex.dispose()
    }
  }, [tier.envLight, gl, scene, invalidate])

  // Shadow map size follows the quality tier; frustum follows the mode.
  useEffect(() => {
    const l = sun.current
    if (!l) return
    const r = SHADOW_R[mode]
    const cam = l.shadow.camera
    cam.left = -r
    cam.right = r
    cam.top = r
    cam.bottom = -r
    cam.updateProjectionMatrix()
    l.shadow.mapSize.set(tier.shadowMapSize, tier.shadowMapSize)
    l.shadow.map?.dispose()
    l.shadow.map = null
    invalidate()
  }, [tier.shadowMapSize, mode, invalidate])

  useFrame(() => {
    const l = sun.current
    const h = hemi.current
    if (l) {
      l.position.copy(target.position).addScaledVector(env.sunDir, LIGHT_DIST)
      l.color.copy(env.sunColor)
      l.intensity = env.sunI
      l.shadow.radius = 4 + 10 * env.shadowSoft
      l.shadow.intensity = 1 - 0.45 * env.shadowSoft
    }
    if (h) {
      h.color.copy(env.hemiSky)
      h.groundColor.copy(env.hemiGround)
      h.intensity = env.hemiI * (tier.envLight ? 1 : 1.6)
    }
    backdrop.m.uniforms.uTop.value.copy(env.backTop)
    backdrop.m.uniforms.uBottom.value.copy(env.backBottom)
    const fog = scene.fog as Fog | null
    if (fog) {
      fog.color.copy(env.fogColor)
      fog.near = env.fogNear
      fog.far = env.fogFar
    }
    scene.environmentIntensity = env.envI
    ;(floorMat as MeshStandardMaterial).color.copy(env.fogColor)
  })

  return (
    <>
      <mesh geometry={backdrop.g} material={backdrop.m} frustumCulled={false} renderOrder={-1000} />
      <hemisphereLight ref={hemi} />
      <primitive object={target} />
      <directionalLight
        ref={sun}
        target={target}
        castShadow
        shadow-camera-near={300}
        shadow-camera-far={1700}
        shadow-bias={-0.0004}
        shadow-normalBias={0.6}
      />
      {mode === 'studio' && (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, FLOOR_Y, 0]} receiveShadow material={floorMat}>
          <circleGeometry args={[6000, 48]} />
        </mesh>
      )}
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
