import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import type { ComponentProps, ReactNode } from 'react'
import { AdditiveBlending, MathUtils, PlaneGeometry, ShaderMaterial, Color } from 'three'
import type { BufferGeometry, Group, PointLight } from 'three'
import { useFrame } from '@react-three/fiber'
import { houseConfig, type FacadeId, type Opening } from '../config/houseConfig'
import { computeLayout } from '../config/layout'
import type { Look } from '../config/looks'
import { PieceGeometries, hipRoofGeometry, panel, pyramidGeometry } from './geometry'
import { WINDOW_LIGHT, useHouseMaterials, type HouseMaterials } from './materials'
import type { WoodUniforms } from './woodMaterial'
import type { EnvController } from './env/controller'

const cfg = houseConfig
const L = computeLayout(cfg)
const BODY_CX = (L.body.x0 + L.body.x1) / 2

/** Mesh that casts and receives shadows. */
function M(props: ComponentProps<'mesh'>) {
  return <mesh castShadow receiveShadow {...props} />
}

/**
 * Every static geometry of the house, baked where it sits so meshes stay at their group's origin
 * and wood grain runs continuously across pieces of the same panel.
 */
function buildGeometries() {
  const { body, tower, base } = L
  const W = body.x1 - body.x0
  const D = body.z1 - body.z0
  const H = body.height
  const t = body.wall
  const s = cfg.slot
  const Y: [number, number, number] = [0, 1, 0]
  const X: [number, number, number] = [1, 0, 0]

  const geos = {
    base: panel([base.width, base.thickness, base.depth], [0, -base.thickness / 2, 0], { grain: X, seed: 0.17, plyAxis: 1, bevel: 1.2 }),
    front: panel([W, H, t], [BODY_CX, H / 2, body.z1 - t / 2], { grain: Y, seed: 0.29, plyAxis: 2 }),
    left: panel([t, H, D - 2 * t], [body.x0 + t / 2, H / 2, 0], { grain: Y, seed: 0.41, plyAxis: 0 }),
    right: panel([t, H, D - 2 * t], [body.x1 - t / 2, H / 2, 0], { grain: Y, seed: 0.53, plyAxis: 0 }),
    // Back panel in the back facade's own frame (z = 0 outside, z = -t inside), cut around the slot.
    back: (
      [
        [0, s.x0, 0, H],
        [s.x1, W, 0, H],
        [s.x0, s.x1, 0, s.y0],
        [s.x0, s.x1, s.y1, H],
      ] as const
    ).map(([u0, u1, v0, v1]) =>
      panel([u1 - u0, v1 - v0, t], [(u0 + u1) / 2, (v0 + v1) / 2, -t / 2], { grain: Y, seed: 0.67, plyAxis: 2, bevel: 0.5 }),
    ),
    tower: panel([tower.x1 - tower.x0, tower.height, tower.z1 - tower.z0], [(tower.x0 + tower.x1) / 2, tower.height / 2, (tower.z0 + tower.z1) / 2], {
      grain: Y,
      seed: 0.71,
    }),
    pyramid: pyramidGeometry(tower.x1 - tower.x0, tower.z1 - tower.z0, tower.pyramidHeight, 1),
    // Roof parts in the roof group's frame (x centred on the body, y = 0 at the eaves).
    roof: hipRoofGeometry(body.x0 - BODY_CX, body.x1 - BODY_CX, body.z0, body.z1, cfg.roof.height, cfg.roof.ridge, 1),
    plug: panel([W - 2 * t, cfg.roof.plugThickness, D - 2 * t], [0, -cfg.roof.plugThickness / 2, 0], { grain: X, seed: 0.79, plyAxis: 1, bevel: 0.5 }),
    chimneys: cfg.chimneys.map((c, i) => {
      const h = c.top - H
      return panel([c.x1 - c.x0, h, c.size], [body.x0 + (c.x0 + c.x1) / 2 - BODY_CX, h / 2, 0], { grain: Y, seed: 0.88 + i * 0.05 })
    }),
  }
  const all = (): BufferGeometry[] => [geos.base, geos.front, geos.left, geos.right, ...geos.back, geos.tower, geos.pyramid, geos.roof, geos.plug, ...geos.chimneys]
  return { ...geos, dispose: () => all().forEach((g) => g.dispose()) }
}

interface HouseProps {
  look: Look
  roofOpen: boolean
  reducedMotion: boolean
  /** 0 = low tier: simpler wood shader. */
  detail: 0 | 1
  uniforms: WoodUniforms
  env: EnvController
}

/** Windows that stay dark at night (facade, index): a lived-in house is never fully lit. */
const DARK_WINDOWS = new Set(['left:1', 'back:4', 'right:0', 'towerBack:0'])
const isWindow = (o: Opening) => o.y > 0

export function House({ look, roofOpen, reducedMotion, detail, uniforms, env }: HouseProps) {
  const mats = useHouseMaterials(look, detail, uniforms)
  const glow = useMemo(() => createGlow(), [])
  const interior = useRef<PointLight>(null)
  const pieces = useMemo(() => new PieceGeometries(cfg.openingDepth, cfg.openingBevel), [])
  const geo = useMemo(() => buildGeometries(), [])

  useEffect(
    () => () => {
      pieces.dispose()
      geo.dispose()
      glow.geometry.dispose()
      glow.material.dispose()
    },
    [pieces, geo, glow],
  )

  // Night: windows glow, light spills on the walls, the slot and the inside get a warm light.
  useFrame(() => {
    const n = env.night
    for (const m of Object.values(mats.lit)) m.emissiveIntensity = n * 1.25
    mats.slot.slot.emissive.set(WINDOW_LIGHT)
    mats.slot.slot.emissiveIntensity = n * 0.5
    glow.material.uniforms.uStrength.value = n * 0.55
    if (interior.current) interior.current.intensity = n * 9000
  })

  const { body, tower } = L
  const back = L.facades.back

  return (
    <group name="house">
      <M geometry={geo.base} material={mats.slot.base} />

      <group name="walls">
        <M geometry={geo.front} material={mats.slot.walls} />
        <M geometry={geo.left} material={mats.slot.walls} />
        <M geometry={geo.right} material={mats.slot.walls} />
        <group position={back.origin} rotation={[0, back.rotY, 0]}>
          {geo.back.map((g, i) => (
            <M key={i} geometry={g} material={mats.slot.walls} />
          ))}
          <SlotLining mats={mats} />
        </group>
      </group>

      <Interior mats={mats} />
      <pointLight ref={interior} position={[BODY_CX, 70, 0]} color={WINDOW_LIGHT} intensity={0} distance={240} decay={2} />

      <M geometry={geo.tower} material={mats.slot.tower} />
      <M geometry={geo.pyramid} material={mats.slot.pyramid} position={[(tower.x0 + tower.x1) / 2, tower.height, (tower.z0 + tower.z1) / 2]} />

      {/* Applied windows and doors */}
      {(Object.keys(cfg.openings) as FacadeId[]).map((id) => {
        const f = L.facades[id]
        return (
          <group key={id} position={f.origin} rotation={[0, f.rotY, 0]}>
            {cfg.openings[id].map((o, i) => {
              const lit = isWindow(o) && !DARK_WINDOWS.has(`${id}:${i}`)
              return (
                <group key={i}>
                  <Piece o={o} pieces={pieces} mats={mats} lit={lit} />
                  {lit && (
                    <mesh
                      geometry={glow.geometry}
                      material={glow.material}
                      position={[o.x, o.y + o.h / 2, 0.3]}
                      scale={[o.w * 2.8, o.h * 2.6, 1]}
                      renderOrder={5}
                    />
                  )}
                </group>
              )
            })}
          </group>
        )
      })}

      <Roof open={roofOpen} instant={reducedMotion} height={body.height}>
        <M geometry={geo.roof} material={[mats.slot.roof, mats.slot.roofUnder]} />
        <M geometry={geo.plug} material={mats.slot.roofUnder} />
        {geo.chimneys.map((g, i) => (
          <M key={i} geometry={g} material={mats.paint[cfg.chimneys[i].paint]} />
        ))}
      </Roof>
    </group>
  )
}

function Piece({ o, pieces, mats, lit }: { o: Opening; pieces: PieceGeometries; mats: HouseMaterials; lit: boolean }) {
  const set = lit ? mats.lit : mats.paint
  if (o.kind === 'oval') return <M geometry={pieces.oval(o.w, o.h)} material={set[o.paint]} position={[o.x, o.y + o.h / 2, 0]} />
  if (o.kind === 'rect') return <M geometry={pieces.rect(o.w, o.h)} material={set[o.paint]} position={[o.x, o.y + o.h / 2, 0]} />
  const lowH = o.h - o.capHeight
  return (
    <>
      <M geometry={pieces.rect(o.w, lowH)} material={mats.paint[o.paint]} position={[o.x, o.y + lowH / 2, 0]} />
      <M geometry={pieces.archCap(o.w, o.capHeight - o.w / 2)} material={mats.paint[o.capPaint]} position={[o.x, o.y + lowH, 0]} />
    </>
  )
}

/** Painted lining inside the ticket slot (back facade frame). */
function SlotLining({ mats }: { mats: HouseMaterials }) {
  const s = cfg.slot
  const t = L.body.wall
  const sw = s.x1 - s.x0
  const sh = s.y1 - s.y0
  const cx = (s.x0 + s.x1) / 2
  const cy = (s.y0 + s.y1) / 2
  const e = 0.05 // avoids z-fighting with the wall
  return (
    <>
      <mesh position={[cx, s.y0 + e, -t / 2]} rotation={[-Math.PI / 2, 0, 0]} material={mats.slot.slot}>
        <planeGeometry args={[sw, t]} />
      </mesh>
      <mesh position={[cx, s.y1 - e, -t / 2]} rotation={[Math.PI / 2, 0, 0]} material={mats.slot.slot}>
        <planeGeometry args={[sw, t]} />
      </mesh>
      <mesh position={[s.x0 + e, cy, -t / 2]} rotation={[0, Math.PI / 2, 0]} material={mats.slot.slot}>
        <planeGeometry args={[t, sh]} />
      </mesh>
      <mesh position={[s.x1 - e, cy, -t / 2]} rotation={[0, -Math.PI / 2, 0]} material={mats.slot.slot}>
        <planeGeometry args={[t, sh]} />
      </mesh>
    </>
  )
}

/** Printer + ESP32 placeholders against the back wall (plans p.3). */
function Interior({ mats }: { mats: HouseMaterials }) {
  const { body } = L
  const { printer: p, esp32: e } = cfg.interior
  const zBack = body.z0 + body.wall
  return (
    <group name="interior">
      <M position={[body.x0 + (p.x0 + p.x1) / 2, p.height / 2, zBack + p.depth / 2]} material={mats.slot.interior}>
        <boxGeometry args={[p.x1 - p.x0, p.height, p.depth]} />
      </M>
      <M position={[body.x0 + (e.x0 + e.x1) / 2, e.height / 2, zBack + e.depth / 2]} material={mats.slot.interior}>
        <boxGeometry args={[e.x1 - e.x0, e.height, e.depth]} />
      </M>
    </group>
  )
}

/** Removable roof: lifts (and tilts slightly, like plans p.5) as one piece. */
function Roof({ open, instant, height, children }: { open: boolean; instant: boolean; height: number; children: ReactNode }) {
  const ref = useRef<Group>(null)
  const t = useRef(open ? 1 : 0)

  const place = (k: number) => {
    const g = ref.current
    if (!g) return
    const e = k * k * (3 - 2 * k) // smoothstep
    g.position.y = height + cfg.roof.liftHeight * e
    g.rotation.z = MathUtils.degToRad(cfg.roof.liftTiltDeg) * e
  }

  // Initial placement only; afterwards the roof moves in useFrame (props stay constant).
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => place(t.current), [])

  useFrame((state, dt) => {
    const target = open ? 1 : 0
    if (t.current === target) return
    t.current = instant ? target : MathUtils.clamp(t.current + Math.sign(target - t.current) * dt * 1.6, 0, 1)
    place(t.current)
    state.invalidate()
  })

  return (
    <group ref={ref} name="roof" position-x={BODY_CX}>
      {children}
    </group>
  )
}

/** Soft warm light spilling on the wall around a lit window (additive, no texture). */
function createGlow() {
  const geometry = new PlaneGeometry(1, 1)
  const material = new ShaderMaterial({
    uniforms: { uColor: { value: new Color(WINDOW_LIGHT) }, uStrength: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uStrength;
      varying vec2 vUv;
      void main() {
        float d = length(vUv - 0.5) * 2.0;
        float a = pow(max(1.0 - d, 0.0), 2.2) * uStrength;
        gl_FragColor = vec4(uColor * a, 1.0);
        #include <colorspace_fragment>
      }`,
    transparent: true,
    blending: AdditiveBlending,
    depthWrite: false,
    fog: false,
  })
  return { geometry, material }
}
