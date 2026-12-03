import { useEffect, useMemo, useRef } from 'react'
import type { Group } from 'three'
import { NO_NORMALS } from '../PostFX'
import { BufferGeometry, Color, DoubleSide, Float32BufferAttribute, InstancedBufferAttribute, InstancedBufferGeometry, ShaderMaterial, Vector2 } from 'three'
import { useFrame, useThree } from '@react-three/fiber'
import type { SceneMode } from '../../config/environment'
import type { EnvController } from './controller'
import { FLOOR_Y, PRECIP_RADIUS, groundAt, useShore, waterY, rng } from './ground'

/*
 * Rain streaks, splashes and snow flakes (PRD §6.3). Each is one draw call; positions are
 * computed in the vertex shader from a time uniform, so nothing is allocated per frame.
 * Intensity scales the drawn count (instanceCount / drawRange) and the opacity.
 */

const TOP = 430

/** Max particles per quality tier. */
export interface PrecipBudget {
  rain: number
  snow: number
}

function disk(r: () => number, radius: number) {
  const a = r() * Math.PI * 2
  const d = Math.sqrt(r()) * radius
  return [Math.cos(a) * d, Math.sin(a) * d] as const
}

/* ---------- Rain ---------- */

const RAIN_VERT = /* glsl */ `
attribute vec4 aDrop; // x, z, phase, speed jitter
uniform float uTime;
uniform float uTop;
uniform float uBottom;
uniform float uSpeed;
uniform float uLen;
uniform float uWidth;
uniform vec2 uWind;
varying float vT;
void main() {
  float h = uTop - uBottom;
  float fall = uSpeed * (0.85 + 0.3 * aDrop.w);
  float y = uTop - mod(uTime * fall + aDrop.z * h, h);
  vec3 dir = normalize(vec3(uWind.x, -1.0, uWind.y));
  // Wind pushes drops sideways as they fall.
  vec3 head = vec3(aDrop.x, y, aDrop.y) + vec3(uWind.x, 0.0, uWind.y) * (uTop - y);
  vec3 tail = head - dir * uLen;
  vec4 hv = modelViewMatrix * vec4(head, 1.0);
  vec4 tv = modelViewMatrix * vec4(tail, 1.0);
  vec2 d = tv.xy - hv.xy;
  vec2 n = normalize(vec2(-d.y, d.x) + 1e-6);
  vec4 mv = mix(hv, tv, position.y);
  mv.xy += n * position.x * uWidth;
  vT = position.y;
  gl_Position = projectionMatrix * mv;
}`
const RAIN_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
varying float vT;
void main() {
  float a = uOpacity * (1.0 - vT * 0.8);
  if (a < 0.04) discard;
  gl_FragColor = vec4(uColor, a);
  #include <colorspace_fragment>
}`

/* ---------- Splashes: small rings on the ground ---------- */

const SPLASH_VERT = /* glsl */ `
attribute vec4 aSplash; // x, y, z, phase
uniform float uTime;
varying vec2 vP;
varying float vLife;
void main() {
  float t = fract(uTime * 1.6 + aSplash.w);
  float r = mix(1.0, 6.5, t);
  vP = position.xy;
  vLife = t;
  vec3 p = vec3(aSplash.x + position.x * r, aSplash.y + 0.4, aSplash.z + position.y * r);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`
const SPLASH_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
varying vec2 vP;
varying float vLife;
void main() {
  float d = length(vP);
  float ring = smoothstep(0.62, 0.82, d) * (1.0 - smoothstep(0.82, 1.0, d));
  gl_FragColor = vec4(uColor, ring * (1.0 - vLife) * uOpacity);
  #include <colorspace_fragment>
}`

/* ---------- Snow: soft round points ---------- */

const SNOW_VERT = /* glsl */ `
attribute float aSize;
uniform float uTime;
uniform float uTop;
uniform float uBottom;
uniform float uSpeed;
uniform float uScale;
uniform vec2 uWind;
void main() {
  float phase = position.y; // position = (x, phase, z)
  float h = uTop - uBottom;
  float y = uTop - mod(uTime * uSpeed * (0.7 + 0.6 * fract(phase * 7.3)) + phase * h, h);
  vec3 p = vec3(position.x, y, position.z);
  p.x += sin(uTime * 0.9 + phase * 31.0) * 9.0 + uWind.x * (uTop - y);
  p.z += cos(uTime * 0.7 + phase * 17.0) * 7.0 + uWind.y * (uTop - y);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_PointSize = aSize * uScale / -mv.z;
  gl_Position = projectionMatrix * mv;
}`
const SNOW_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
void main() {
  float a = smoothstep(0.5, 0.18, length(gl_PointCoord - 0.5)) * uOpacity;
  if (a < 0.3) discard;
  gl_FragColor = vec4(uColor, a);
  #include <colorspace_fragment>
}`

/**
 * Rain and snow write depth (with a discard on faint pixels) so depth of field and SSAO see
 * them where they are: without depth the bokeh pass blurs them into the backdrop.
 */
function material(vertexShader: string, fragmentShader: string, extra: Record<string, { value: unknown }>, depthWrite = true) {
  return new ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uColor: { value: new Color() }, uOpacity: { value: 0 }, ...extra },
    vertexShader,
    fragmentShader,
    transparent: true,
    depthWrite,
    fog: false,
  })
}

const RAIN_DAY = new Color('#6d7f9c')
const RAIN_NIGHT = new Color('#a3b4d8')
const SNOW_DAY = new Color('#ffffff')
const SNOW_NIGHT = new Color('#aab6d6')

export function Precipitation({ env, mode, budget }: { env: EnvController; mode: SceneMode; budget: PrecipBudget }) {
  const size = useThree((s) => s.size)
  const viewport = useThree((s) => s.viewport)
  const camera = useThree((s) => s.camera)
  const group = useRef<Group>(null)
  useEffect(() => {
    const g = group.current
    if (!g) return
    g.children.forEach((c) => NO_NORMALS.add(c))
    return () => g.children.forEach((c) => NO_NORMALS.delete(c))
  }, [])

  // Splashes land on the beach and the water: follow their height.
  const shore = useShore()
  const shapeKey = `${shore.band}|${shore.height}|${shore.curve}`
  const sys = useMemo(() => {
    const R = PRECIP_RADIUS[mode]
    const r = rng(mode === 'studio' ? 7 : 9)

    // Rain: one quad, instanced.
    const rainGeo = new InstancedBufferGeometry()
    rainGeo.setAttribute('position', new Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3))
    rainGeo.setIndex([0, 1, 2, 0, 2, 3])
    const drops = new Float32Array(budget.rain * 4)
    for (let i = 0; i < budget.rain; i++) {
      const [x, z] = disk(r, R)
      drops.set([x, z, r(), r()], i * 4)
    }
    rainGeo.setAttribute('aDrop', new InstancedBufferAttribute(drops, 4))
    rainGeo.instanceCount = 0
    const rainMat = material(RAIN_VERT, RAIN_FRAG, {
      uTop: { value: TOP },
      uBottom: { value: mode === 'diorama' ? waterY() : FLOOR_Y },
      uSpeed: { value: 950 },
      uLen: { value: 18 },
      uWidth: { value: 0.42 },
      uWind: { value: new Vector2() },
    })

    // Billboarded in the shader: its winding depends on the view, so draw both sides.
    rainMat.side = DoubleSide

    // Splashes where drops land (not under the roof, not off the island).
    const splashN = Math.round(budget.rain / 12)
    const splashGeo = new InstancedBufferGeometry()
    splashGeo.setAttribute('position', new Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3))
    splashGeo.setIndex([0, 2, 1, 0, 3, 2])
    const splashes: number[] = []
    for (let tries = 0; splashes.length < splashN * 4 && tries < splashN * 20; tries++) {
      const [x, z] = disk(r, R * 0.9)
      const y = groundAt(x, z, mode)
      if (y !== null) splashes.push(x, y, z, r())
    }
    splashGeo.setAttribute('aSplash', new InstancedBufferAttribute(new Float32Array(splashes), 4))
    splashGeo.instanceCount = 0
    const splashMat = material(SPLASH_VERT, SPLASH_FRAG, {}, false)

    // Snow.
    const snowGeo = new BufferGeometry()
    const flakes = new Float32Array(budget.snow * 3)
    const sizes = new Float32Array(budget.snow)
    for (let i = 0; i < budget.snow; i++) {
      const [x, z] = disk(r, R)
      flakes.set([x, r(), z], i * 3)
      sizes[i] = 2.2 + r() * 2
    }
    snowGeo.setAttribute('position', new Float32BufferAttribute(flakes, 3))
    snowGeo.setAttribute('aSize', new Float32BufferAttribute(sizes, 1))
    snowGeo.setDrawRange(0, 0)
    const snowMat = material(SNOW_VERT, SNOW_FRAG, {
      uTop: { value: TOP },
      uBottom: { value: mode === 'diorama' ? waterY() : FLOOR_Y },
      uSpeed: { value: 55 },
      uScale: { value: 1 },
      uWind: { value: new Vector2() },
    })
    return { rainGeo, rainMat, splashGeo, splashMat, splashN: splashes.length / 4, snowGeo, snowMat }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, budget.rain, budget.snow, shapeKey])

  useEffect(
    () => () => {
      sys.rainGeo.dispose()
      sys.rainMat.dispose()
      sys.splashGeo.dispose()
      sys.splashMat.dispose()
      sys.snowGeo.dispose()
      sys.snowMat.dispose()
    },
    [sys],
  )

  // Point size in pixels for a flake 1 mm wide at distance 1 (perspective camera).
  useEffect(() => {
    const fov = 'fov' in camera ? (camera as { fov: number }).fov : 25
    sys.snowMat.uniforms.uScale.value = (size.height * viewport.dpr) / (2 * Math.tan((fov * Math.PI) / 360))
  }, [sys, size.height, viewport.dpr, camera])

  useFrame(() => {
    const c = env.ch
    const t = env.time
    // Wind slant: from the west (+x), a little towards the viewer.
    const wx = 0.06 + 0.5 * c.wind
    const rain = c.rain
    sys.rainGeo.instanceCount = Math.ceil(budget.rain * 0.55 * Math.min(1, rain))
    sys.rainMat.uniforms.uTime.value = t
    sys.rainMat.uniforms.uOpacity.value = Math.min(1, rain * 1.6) * 0.42
    sys.rainMat.uniforms.uWind.value.set(wx, 0.08 * c.wind)
    sys.rainMat.uniforms.uColor.value.copy(RAIN_DAY).lerp(RAIN_NIGHT, env.night)
    sys.splashGeo.instanceCount = Math.ceil(sys.splashN * Math.min(1, rain * 1.3))
    sys.splashMat.uniforms.uTime.value = t
    sys.splashMat.uniforms.uOpacity.value = Math.min(1, rain * 1.5) * 0.6
    sys.splashMat.uniforms.uColor.value.copy(RAIN_NIGHT).lerp(SNOW_DAY, 0.4)

    const snow = c.snow
    sys.snowGeo.setDrawRange(0, Math.ceil(budget.snow * Math.min(1, snow * 1.2)))
    sys.snowMat.uniforms.uTime.value = t
    sys.snowMat.uniforms.uOpacity.value = Math.min(1, snow * 1.8) * 0.95
    sys.snowMat.uniforms.uWind.value.set(0.04 + 0.15 * c.wind, 0.02)
    sys.snowMat.uniforms.uColor.value.copy(SNOW_DAY).lerp(SNOW_NIGHT, env.night)
  })

  return (
    <group ref={group} name="precipitation">
      <mesh geometry={sys.rainGeo} material={sys.rainMat} frustumCulled={false} renderOrder={10} />
      <mesh geometry={sys.splashGeo} material={sys.splashMat} frustumCulled={false} renderOrder={9} />
      <points geometry={sys.snowGeo} material={sys.snowMat} frustumCulled={false} renderOrder={11} />
    </group>
  )
}
