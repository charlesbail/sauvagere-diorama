'use client'

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Box3, BoxGeometry, CanvasTexture, DoubleSide, EdgesGeometry, MathUtils, Object3D, Plane, SRGBColorSpace, Spherical, Vector3, type PerspectiveCamera } from 'three'
import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber'
import { Html, TransformControls } from '@react-three/drei'
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib'
import { FLOOR_Y, heightAt, insideIsland, useShore } from '@/src/house/scene/env/ground'
import { loadMerged, type Loaded } from '../props/models'
import { CELL, COLS, GRID, ROWS, type SceneryProp } from './format'
import { addProp, beginDrag, dragTo, editorStore, endDrag, getEditor, setEditor, useEditor } from './store'

/*
 * Layout editor, inside the canvas (sandbox only): top-down camera, the lettered grid, ground
 * clicks (place / deselect), the selection box and the TransformControls gizmo. The props
 * themselves are drawn and picked by the prop test bed.
 */

interface SavedView {
  position: Vector3
  target: Vector3
  minPolarAngle: number
  maxDistance: number
}

const MARGIN = 46 // room for the row / column labels around the grid (mm)

export function SceneryEditor() {
  const s = useEditor()
  const [models, setModels] = useState<Map<string, Loaded> | null>(null)
  useEffect(() => {
    loadMerged().then(setModels)
  }, [])

  return (
    <group name="scenery-editor">
      <EditorCamera editing={s.editing} />
      {s.editing && (
        <>
          <Grid />
          <GroundCatcher />
          {models && <Selection models={models} />}
        </>
      )}
    </group>
  )
}

/* ---------- Camera: top-down while editing, back to the previous view after ---------- */

function EditorCamera({ editing }: { editing: boolean }) {
  const camera = useThree((s) => s.camera) as PerspectiveCamera
  const controls = useThree((s) => s.controls) as OrbitControlsImpl | null
  const size = useThree((s) => s.size)
  const invalidate = useThree((s) => s.invalidate)
  const tween = useRef<{ from: Spherical; to: Spherical; t: number; done?: () => void } | null>(null)

  useEffect(() => {
    if (!controls) return
    const saved = editorStore.view as SavedView | null
    const sph = () => new Spherical().setFromVector3(camera.position.clone().sub(controls.target))
    if (editing) {
      const t = Math.tan(MathUtils.degToRad(camera.fov / 2))
      const aspect = size.width / Math.max(1, size.height)
      const hw = GRID.x1 + MARGIN
      const hh = GRID.z1 + MARGIN
      // Fit the grid on the ground plane (the orbit point sits above it).
      const dist = Math.max(hh / t, hw / (t * aspect)) + (controls.target.y - FLOOR_Y)
      if (!saved) {
        // Entering (a hot reload while editing keeps the saved view and the current camera).
        editorStore.view = {
          position: camera.position.clone(),
          target: controls.target.clone(),
          minPolarAngle: controls.minPolarAngle,
          maxDistance: controls.maxDistance,
        } satisfies SavedView
        tween.current = { from: sph(), to: new Spherical(dist, 0.0001, 0), t: 0 }
      }
      controls.minPolarAngle = 0
      controls.maxDistance = Math.max(controls.maxDistance, dist * 1.6)
      invalidate()
    } else if (saved) {
      editorStore.view = null
      const to = new Spherical().setFromVector3(saved.position.clone().sub(controls.target))
      tween.current = {
        from: sph(),
        to,
        t: 0,
        done: () => {
          controls.minPolarAngle = saved.minPolarAngle
          controls.maxDistance = saved.maxDistance
        },
      }
      invalidate()
    }
  }, [editing, controls, camera, size, invalidate])

  // Clouds hide the island from above: out of the way while editing.
  const scene = useThree((s) => s.scene)
  useEffect(() => {
    const clouds = scene.getObjectByName('clouds')
    if (!clouds || !editing) return
    clouds.visible = false
    invalidate()
    return () => {
      clouds.visible = true
      invalidate()
    }
  }, [editing, scene, invalidate])

  useFrame((_, dt) => {
    const tw = tween.current
    if (!tw || !controls) return
    tw.t = Math.min(1, tw.t + dt / 0.9)
    const e = tw.t < 0.5 ? 4 * tw.t ** 3 : 1 - (-2 * tw.t + 2) ** 3 / 2
    let dTheta = tw.to.theta - tw.from.theta
    while (dTheta > Math.PI) dTheta -= Math.PI * 2
    while (dTheta < -Math.PI) dTheta += Math.PI * 2
    const sp = new Spherical(MathUtils.lerp(tw.from.radius, tw.to.radius, e), MathUtils.lerp(tw.from.phi, tw.to.phi, e), tw.from.theta + dTheta * e)
    camera.position.setFromSpherical(sp).add(controls.target)
    camera.lookAt(controls.target)
    controls.update()
    invalidate()
    if (tw.t >= 1) {
      tween.current = null
      tw.done?.()
    }
  })
  return null
}

/* ---------- Grid A–L × 1–8 ---------- */

function gridTexture() {
  const px = 2 // canvas pixels per mm
  const w = (GRID.x1 - GRID.x0) * px
  const h = (GRID.z1 - GRID.z0) * px
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const g = c.getContext('2d')!
  const cp = CELL * px
  g.strokeStyle = 'rgba(255,255,255,0.85)'
  g.lineWidth = 3
  for (let i = 0; i <= COLS.length; i++) g.strokeRect(i * cp - (i === COLS.length ? 1.5 : -1.5), 0, 0, h)
  for (let j = 0; j <= ROWS; j++) g.strokeRect(0, j * cp - (j === ROWS ? 1.5 : -1.5), w, 0)
  g.font = '600 22px system-ui, sans-serif'
  g.textBaseline = 'top'
  for (let i = 0; i < COLS.length; i++)
    for (let j = 0; j < ROWS; j++) {
      // Canvas top = back of the island (row 8).
      const label = `${COLS[i]}${ROWS - j}`
      g.fillStyle = 'rgba(35,43,93,0.55)'
      g.fillText(label, i * cp + 8, j * cp + 7)
    }
  const t = new CanvasTexture(c)
  t.colorSpace = SRGBColorSpace
  t.anisotropy = 4
  return t
}

const labelStyle: React.CSSProperties = {
  font: '700 13px system-ui, sans-serif',
  color: '#232B5D',
  background: 'rgba(255,255,255,0.85)',
  borderRadius: 6,
  padding: '1px 5px',
  pointerEvents: 'none',
  userSelect: 'none',
  whiteSpace: 'nowrap',
}

function Grid() {
  const texture = useMemo(gridTexture, [])
  useEffect(() => () => texture.dispose(), [texture])
  const y = FLOOR_Y + 0.4
  const w = GRID.x1 - GRID.x0
  const h = GRID.z1 - GRID.z0
  const off = MARGIN * 0.5
  const labels = useMemo(
    () => [
      ...Array.from(COLS).flatMap((c, i) => {
        const x = GRID.x0 + (i + 0.5) * CELL
        return [
          { key: `${c}-front`, text: c, x, z: GRID.z1 + off },
          { key: `${c}-back`, text: c, x, z: GRID.z0 - off },
        ]
      }),
      ...Array.from({ length: ROWS }, (_, r) => {
        const z = GRID.z1 - (r + 0.5) * CELL
        return [
          { key: `${r + 1}-left`, text: String(r + 1), x: GRID.x0 - off, z },
          { key: `${r + 1}-right`, text: String(r + 1), x: GRID.x1 + off, z },
        ]
      }).flat(),
    ],
    [off],
  )
  return (
    <group name="layout-grid">
      <mesh position={[0, y, 0]} rotation-x={-Math.PI / 2} raycast={() => null} renderOrder={2}>
        <planeGeometry args={[w, h]} />
        <meshBasicMaterial map={texture} transparent depthWrite={false} toneMapped={false} fog={false} polygonOffset polygonOffsetFactor={-2} />
      </mesh>
      {labels.map(({ key, text, x, z }) => (
        <Html key={key} position={[x, y, z]} center zIndexRange={[10, 0]}>
          <span style={labelStyle}>{text}</span>
        </Html>
      ))}
      <Html position={[GRID.x1 + off, y, GRID.z1 + off]} center zIndexRange={[10, 0]}>
        <span style={{ ...labelStyle, fontWeight: 500, fontSize: 11 }}>front ↓</span>
      </Html>
    </group>
  )
}

/* ---------- Ground: drop the model being placed, or deselect ---------- */

function GroundCatcher() {
  const onClick = (e: ThreeEvent<MouseEvent>) => {
    if (e.delta > 4) return // that was an orbit drag
    const s = getEditor()
    if (s.dragging) return
    if (s.placing) {
      e.stopPropagation()
      const snap = s.snap
      const r = (v: number) => (snap ? Math.round(v / snap) * snap : v)
      const x = r(e.point.x)
      const z = r(e.point.z)
      if (insideIsland(x, z)) addProp(s.placing, x, z)
      else setEditor({ status: 'Off the island: click on the ground to drop it.' })
    } else if (s.selected) setEditor({ selected: null })
  }
  return (
    <mesh position={[0, FLOOR_Y, 0]} rotation-x={-Math.PI / 2} onClick={onClick}>
      <planeGeometry args={[4000, 4000]} />
      <meshBasicMaterial colorWrite={false} depthWrite={false} />
    </mesh>
  )
}

/* ---------- Selection: box + gizmo ---------- */

function Selection({ models }: { models: Map<string, Loaded> }) {
  const s = useEditor()
  const shore = useShore()
  const invalidate = useThree((st) => st.invalidate)
  const [proxy] = useState(() => new Object3D())
  const prop = s.layout.find((p) => p.id === s.selected) ?? null
  const scaleStart = useRef(1)

  // Store → proxy (not while dragging: the gizmo drives it then).
  useLayoutEffect(() => {
    if (!prop || s.dragging) return
    proxy.position.set(prop.x, heightAt(prop.x, prop.z), prop.z)
    proxy.rotation.set(0, MathUtils.degToRad(prop.rot), 0)
    proxy.scale.setScalar(prop.scale)
    proxy.updateMatrixWorld()
    invalidate()
  }, [prop, s.dragging, proxy, invalidate, shore])

  const box = useMemo(() => {
    const l = prop && models.get(prop.model)
    if (!l) return null
    const bb: Box3 = l.geometry.boundingBox!
    const size = bb.getSize(new Vector3())
    const centre = bb.getCenter(new Vector3())
    const radius = Math.hypot(Math.max(Math.abs(bb.min.x), bb.max.x), Math.max(Math.abs(bb.min.z), bb.max.z))
    return { edges: new EdgesGeometry(new BoxGeometry(size.x * 1.06, size.y * 1.03, size.z * 1.06)), centre, radius }
  }, [prop?.model, models]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => box?.edges.dispose(), [box])

  if (!prop) return null

  const onChange = () => {
    const st = getEditor()
    if (!st.dragging || !st.selected) return
    if (st.mode === 'translate') {
      proxy.position.y = heightAt(proxy.position.x, proxy.position.z)
      dragTo(st.selected, { x: proxy.position.x, z: proxy.position.z })
    } else if (st.mode === 'scale') {
      // Uniform: follow whichever axis moved the most.
      const k = scaleStart.current
      const sc = [proxy.scale.x, proxy.scale.y, proxy.scale.z].reduce((a, b) => (Math.abs(b - k) > Math.abs(a - k) ? b : a), k)
      const next = Math.max(0.05, sc)
      proxy.scale.setScalar(next)
      dragTo(st.selected, { scale: next })
    }
    invalidate()
  }

  return (
    <>
      <primitive object={proxy} />
      {box && (
        <group position={[prop.x, heightAt(prop.x, prop.z), prop.z]} rotation-y={MathUtils.degToRad(prop.rot)} scale={prop.scale}>
          <lineSegments geometry={box.edges} position={box.centre} renderOrder={5} raycast={() => null}>
            <lineBasicMaterial color="#ff5a36" depthTest={false} transparent toneMapped={false} fog={false} />
          </lineSegments>
        </group>
      )}
      {s.mode === 'rotate' && box && <RotateRing prop={prop} radius={box.radius * prop.scale} snap={s.snap > 0} />}
      <TransformControls
        object={proxy}
        mode={s.mode === 'scale' ? 'scale' : 'translate'}
        enabled={s.mode !== 'rotate'}
        visible={s.mode !== 'rotate'}
        showY={s.mode === 'scale'}
        translationSnap={s.snap || null}
        size={0.9}
        onMouseDown={() => {
          scaleStart.current = proxy.scale.x
          beginDrag()
        }}
        onMouseUp={() => endDrag()}
        onObjectChange={onChange}
      />
    </>
  )
}


/*
 * Rotation around Y: a ring on the ground, dragged round the prop. (TransformControls' Y ring
 * measures the drag across the view axis, which vanishes when looking straight down.)
 */
const GROUND = new Plane(new Vector3(0, 1, 0), -FLOOR_Y)
const hit = new Vector3()

function RotateRing({ prop, radius, snap }: { prop: SceneryProp; radius: number; snap: boolean }) {
  const controls = useThree((st) => st.controls) as OrbitControlsImpl | null
  const [hover, setHover] = useState(false)
  const drag = useRef<{ a0: number; rot0: number } | null>(null)
  const r = Math.max(radius * 1.15, 14)
  const angle = (e: ThreeEvent<PointerEvent>) => (e.ray.intersectPlane(GROUND, hit) ? Math.atan2(-(hit.z - prop.z), hit.x - prop.x) : null)

  return (
    <mesh
      position={[prop.x, heightAt(prop.x, prop.z) + 1, prop.z]}
      rotation-x={-Math.PI / 2}
      renderOrder={6}
      onPointerOver={() => setHover(true)}
      onPointerOut={() => setHover(false)}
      onPointerDown={(e) => {
        const a = angle(e)
        if (a === null) return
        e.stopPropagation()
        ;(e.target as Element).setPointerCapture(e.pointerId)
        if (controls) controls.enabled = false
        drag.current = { a0: a, rot0: prop.rot }
        beginDrag()
      }}
      onPointerMove={(e) => {
        const d = drag.current
        const a = d && angle(e)
        if (!d || a === null || a === undefined) return
        let rot = d.rot0 + MathUtils.radToDeg(a - d.a0)
        if (snap) rot = Math.round(rot / 15) * 15
        dragTo(prop.id, { rot })
      }}
      onPointerUp={(e) => {
        if (!drag.current) return
        ;(e.target as Element).releasePointerCapture(e.pointerId)
        drag.current = null
        if (controls) controls.enabled = true
        endDrag()
      }}
    >
      <ringGeometry args={[r, r + Math.max(3, r * 0.14), 64]} />
      <meshBasicMaterial color={hover || drag.current ? '#ffd23f' : '#ff5a36'} transparent opacity={0.9} depthTest={false} toneMapped={false} fog={false} side={DoubleSide} />
    </mesh>
  )
}
