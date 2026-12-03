import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import type { ComponentProps } from 'react'
import { MathUtils } from 'three'
import type { Group } from 'three'
import { useFrame } from '@react-three/fiber'
import { houseConfig, type FacadeId, type Opening } from '../config/houseConfig'
import { computeLayout } from '../config/layout'
import type { Look } from '../config/looks'
import { PieceGeometries, hipRoofGeometry, pyramidGeometry } from './geometry'
import { useHouseMaterials, type HouseMaterials } from './materials'

const cfg = houseConfig
const L = computeLayout(cfg)

/** Mesh that casts and receives shadows. */
function M(props: ComponentProps<'mesh'>) {
  return <mesh castShadow receiveShadow {...props} />
}

interface HouseProps {
  look: Look
  roofOpen: boolean
  reducedMotion: boolean
}

export function House({ look, roofOpen, reducedMotion }: HouseProps) {
  const mats = useHouseMaterials(look)
  const pieces = useMemo(() => new PieceGeometries(cfg.openingDepth, cfg.openingBevel), [])
  const roofGeo = useMemo(() => {
    const { x0, x1, z0, z1 } = L.body
    const cx = (x0 + x1) / 2
    // Built around the body centre so the lift tilt pivots there.
    return hipRoofGeometry(x0 - cx, x1 - cx, z0, z1, cfg.roof.height, cfg.roof.ridge)
  }, [])
  const pyramidGeo = useMemo(() => pyramidGeometry(cfg.tower.width, cfg.tower.depth, cfg.tower.pyramidHeight), [])

  useEffect(
    () => () => {
      pieces.dispose()
      roofGeo.dispose()
      pyramidGeo.dispose()
    },
    [pieces, roofGeo, pyramidGeo],
  )

  const { body, tower, base } = L
  const bodyCx = (body.x0 + body.x1) / 2

  return (
    <group name="house">
      {/* Base plate */}
      <M position={[0, -base.thickness / 2, 0]} material={mats.slot.base}>
        <boxGeometry args={[base.width, base.thickness, base.depth]} />
      </M>

      <Walls mats={mats} />
      <Interior mats={mats} />

      {/* Tower + pyramid */}
      <M position={[(tower.x0 + tower.x1) / 2, tower.height / 2, (tower.z0 + tower.z1) / 2]} material={mats.slot.tower}>
        <boxGeometry args={[tower.x1 - tower.x0, tower.height, tower.z1 - tower.z0]} />
      </M>
      <M
        geometry={pyramidGeo}
        material={mats.slot.pyramid}
        position={[(tower.x0 + tower.x1) / 2, tower.height, (tower.z0 + tower.z1) / 2]}
      />

      {/* Applied windows and doors */}
      {(Object.keys(cfg.openings) as FacadeId[]).map((id) => {
        const f = L.facades[id]
        return (
          <group key={id} position={f.origin} rotation={[0, f.rotY, 0]}>
            {cfg.openings[id].map((o, i) => (
              <Piece key={i} o={o} pieces={pieces} mats={mats} />
            ))}
          </group>
        )
      })}

      <Roof bodyCx={bodyCx} geometry={roofGeo} mats={mats} open={roofOpen} instant={reducedMotion} />
    </group>
  )
}

function Piece({ o, pieces, mats }: { o: Opening; pieces: PieceGeometries; mats: HouseMaterials }) {
  if (o.kind === 'oval') return <M geometry={pieces.oval(o.w, o.h)} material={mats.paint[o.paint]} position={[o.x, o.y + o.h / 2, 0]} />
  if (o.kind === 'rect') return <M geometry={pieces.rect(o.w, o.h)} material={mats.paint[o.paint]} position={[o.x, o.y + o.h / 2, 0]} />
  const lowH = o.h - o.capHeight
  return (
    <>
      <M geometry={pieces.rect(o.w, lowH)} material={mats.paint[o.paint]} position={[o.x, o.y + lowH / 2, 0]} />
      <M geometry={pieces.archCap(o.w, o.capHeight - o.w / 2)} material={mats.paint[o.capPaint]} position={[o.x, o.y + lowH, 0]} />
    </>
  )
}

/** Hollow body: front/back panels run full width, side panels sit between them (plans p.6). */
function Walls({ mats }: { mats: HouseMaterials }) {
  const { body } = L
  const W = body.x1 - body.x0
  const D = body.z1 - body.z0
  const H = body.height
  const t = body.wall
  const cx = (body.x0 + body.x1) / 2
  const s = cfg.slot
  const back = L.facades.back
  const sw = s.x1 - s.x0
  const sh = s.y1 - s.y0
  const e = 0.05 // liner offset, avoids z-fighting

  // Back panel as four blocks around the ticket slot, in the back facade's local frame (z inward = negative).
  const blocks: [number, number, number, number][] = [
    [0, s.x0, 0, H],
    [s.x1, W, 0, H],
    [s.x0, s.x1, 0, s.y0],
    [s.x0, s.x1, s.y1, H],
  ]

  return (
    <group name="walls">
      <M position={[cx, H / 2, body.z1 - t / 2]} material={mats.slot.walls}>
        <boxGeometry args={[W, H, t]} />
      </M>
      <group position={back.origin} rotation={[0, back.rotY, 0]}>
        {blocks.map(([u0, u1, v0, v1], i) => (
          <M key={i} position={[(u0 + u1) / 2, (v0 + v1) / 2, -t / 2]} material={mats.slot.walls}>
            <boxGeometry args={[u1 - u0, v1 - v0, t]} />
          </M>
        ))}
        {/* Painted lining of the slot */}
        <mesh position={[(s.x0 + s.x1) / 2, s.y0 + e, -t / 2]} rotation={[-Math.PI / 2, 0, 0]} material={mats.slot.slot}>
          <planeGeometry args={[sw, t]} />
        </mesh>
        <mesh position={[(s.x0 + s.x1) / 2, s.y1 - e, -t / 2]} rotation={[Math.PI / 2, 0, 0]} material={mats.slot.slot}>
          <planeGeometry args={[sw, t]} />
        </mesh>
        <mesh position={[s.x0 + e, (s.y0 + s.y1) / 2, -t / 2]} rotation={[0, Math.PI / 2, 0]} material={mats.slot.slot}>
          <planeGeometry args={[t, sh]} />
        </mesh>
        <mesh position={[s.x1 - e, (s.y0 + s.y1) / 2, -t / 2]} rotation={[0, -Math.PI / 2, 0]} material={mats.slot.slot}>
          <planeGeometry args={[t, sh]} />
        </mesh>
      </group>
      <M position={[body.x0 + t / 2, H / 2, 0]} material={mats.slot.walls}>
        <boxGeometry args={[t, H, D - 2 * t]} />
      </M>
      <M position={[body.x1 - t / 2, H / 2, 0]} material={mats.slot.walls}>
        <boxGeometry args={[t, H, D - 2 * t]} />
      </M>
    </group>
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

interface RoofProps {
  bodyCx: number
  geometry: ReturnType<typeof hipRoofGeometry>
  mats: HouseMaterials
  open: boolean
  instant: boolean
}

/** Removable roof: hip roof + bare-wood plug + chimneys, lifted as one piece. */
function Roof({ bodyCx, geometry, mats, open, instant }: RoofProps) {
  const ref = useRef<Group>(null)
  const t = useRef(open ? 1 : 0)
  const { body } = L
  const H = body.height
  const plugT = cfg.roof.plugThickness

  const place = (k: number) => {
    const g = ref.current
    if (!g) return
    const e = k * k * (3 - 2 * k) // smoothstep
    g.position.y = H + cfg.roof.liftHeight * e
    g.rotation.z = MathUtils.degToRad(cfg.roof.liftTiltDeg) * e
  }

  // Initial placement only; afterwards the roof is moved in useFrame (props stay constant).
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
    <group ref={ref} name="roof" position-x={bodyCx}>
      <M geometry={geometry} material={[mats.slot.roof, mats.slot.roofUnder]} />
      <M position={[0, -plugT / 2, 0]} material={mats.slot.roofUnder}>
        <boxGeometry args={[body.x1 - body.x0 - 2 * body.wall, plugT, body.z1 - body.z0 - 2 * body.wall]} />
      </M>
      {cfg.chimneys.map((c, i) => {
        const h = c.top - H
        return (
          <M key={i} position={[body.x0 + (c.x0 + c.x1) / 2 - bodyCx, h / 2, 0]} material={mats.paint[c.paint]}>
            <boxGeometry args={[c.x1 - c.x0, h, c.size]} />
          </M>
        )
      })}
    </group>
  )
}
