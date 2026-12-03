import { BufferGeometry, ExtrudeGeometry, Float32BufferAttribute, IcosahedronGeometry, Shape, Vector3 } from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { ConvexGeometry } from 'three/examples/jsm/geometries/ConvexGeometry.js'

export type Vec3 = [number, number, number]

/** How a piece of wood is cut: read by the wood shader (see woodMaterial.ts). */
export interface WoodCut {
  /** Grain direction in object space. */
  grain: Vec3
  /** 0..1, per panel tone variation. Omit to derive it from the mesh position. */
  seed?: number
  /** Plywood: stacking axis (object space) and position of the panel's face along it. */
  ply?: { axis: Vec3; offset: number }
}

export function setWood(g: BufferGeometry, cut: WoodCut): BufferGeometry {
  const n = g.getAttribute('position').count
  const wood = new Float32Array(n * 4)
  const ply = new Float32Array(n * 4)
  const [gx, gy, gz] = cut.grain
  const seed = cut.seed ?? 0
  const pa = cut.ply?.axis ?? [0, 0, 0]
  const po = cut.ply?.offset ?? 0
  for (let i = 0; i < n; i++) {
    wood.set([gx, gy, gz, seed], i * 4)
    ply.set([pa[0], pa[1], pa[2], po], i * 4)
  }
  g.setAttribute('aWood', new Float32BufferAttribute(wood, 4))
  g.setAttribute('aPly', new Float32BufferAttribute(ply, 4))
  return g
}

/**
 * Box with rounded edges (PRD §4.3 bevel), baked at `center` so meshes sit at the origin of
 * their group and the grain stays continuous across panels of the same frame.
 * For plywood, `plyAxis` is the thickness axis (0 = x, 1 = y, 2 = z).
 */
export function panel(size: Vec3, center: Vec3, opts: { grain: Vec3; seed: number; plyAxis?: 0 | 1 | 2; bevel?: number }): BufferGeometry {
  const r = Math.min(opts.bevel ?? 0.8, Math.min(...size) / 2 - 0.01)
  const g = new RoundedBoxGeometry(size[0], size[1], size[2], 2, r)
  g.translate(center[0], center[1], center[2])
  let ply: WoodCut['ply']
  if (opts.plyAxis !== undefined) {
    const axis: Vec3 = [0, 0, 0]
    axis[opts.plyAxis] = 1
    ply = { axis, offset: center[opts.plyAxis] - size[opts.plyAxis] / 2 }
  }
  return setWood(g, { grain: opts.grain, seed: opts.seed, ply })
}

/* ---------- Convex solids with rounded edges (roof, pyramid) ---------- */

/**
 * Rounds the edges of a convex polyhedron: every face plane is pushed in by `r`, and a small
 * sphere is placed at each new corner; the convex hull of those spheres is the bevelled solid.
 * Faces are vertex-index loops, counter-clockwise seen from outside.
 */
export function bevelledConvex(verts: Vec3[], faces: number[][], r: number): BufferGeometry {
  const V = verts.map((v) => new Vector3(...v))
  const planes = faces.map((f) => {
    const n = new Vector3()
    for (let i = 0; i < f.length; i++) {
      const a = V[f[i]], b = V[f[(i + 1) % f.length]]
      n.x += (a.y - b.y) * (a.z + b.z)
      n.y += (a.z - b.z) * (a.x + b.x)
      n.z += (a.x - b.x) * (a.y + b.y)
    }
    n.normalize()
    return { n, d: n.dot(V[f[0]]) - r }
  })
  const dirs = sphereDirs()
  const points: Vector3[] = []
  V.forEach((_, vi) => {
    const touching = planes.filter((_, fi) => faces[fi].includes(vi))
    const c = solve3(touching) ?? V[vi]
    for (const d of dirs) points.push(c.clone().addScaledVector(d, r))
  })
  const g = new ConvexGeometry(points)
  g.deleteAttribute('uv')
  return g
}

let _dirs: Vector3[] | null = null
function sphereDirs(): Vector3[] {
  if (_dirs) return _dirs
  const ico = new IcosahedronGeometry(1, 2)
  const p = ico.getAttribute('position')
  const seen = new Map<string, Vector3>()
  for (let i = 0; i < p.count; i++) {
    const v = new Vector3().fromBufferAttribute(p, i).normalize()
    seen.set(`${v.x.toFixed(4)},${v.y.toFixed(4)},${v.z.toFixed(4)}`, v)
  }
  ico.dispose()
  _dirs = [...seen.values()]
  return _dirs
}

/** Point where the first three independent planes meet. */
function solve3(planes: { n: Vector3; d: number }[]): Vector3 | null {
  for (let i = 0; i < planes.length; i++)
    for (let j = i + 1; j < planes.length; j++)
      for (let k = j + 1; k < planes.length; k++) {
        const a = planes[i], b = planes[j], c = planes[k]
        const bc = new Vector3().crossVectors(b.n, c.n)
        const det = a.n.dot(bc)
        if (Math.abs(det) < 1e-6) continue
        const ca = new Vector3().crossVectors(c.n, a.n)
        const ab = new Vector3().crossVectors(a.n, b.n)
        return bc.multiplyScalar(a.d).addScaledVector(ca, b.d).addScaledVector(ab, c.d).divideScalar(det)
      }
  return null
}

/** Sorts triangles into material groups by a classifier (non-indexed geometry). */
export function groupTriangles(g: BufferGeometry, classify: (normal: Vector3) => number): BufferGeometry {
  const names = Object.keys(g.attributes)
  const count = g.getAttribute('position').count
  const nrm = g.getAttribute('normal')
  const buckets = new Map<number, number[]>()
  const n = new Vector3()
  for (let t = 0; t < count; t += 3) {
    n.fromBufferAttribute(nrm, t)
    const k = classify(n)
    if (!buckets.has(k)) buckets.set(k, [])
    buckets.get(k)!.push(t)
  }
  const out = new BufferGeometry()
  const order = [...buckets.keys()].sort((a, b) => a - b)
  for (const name of names) {
    const src = g.getAttribute(name)
    const dst = new Float32Array(count * src.itemSize)
    let w = 0
    for (const k of order)
      for (const t of buckets.get(k)!)
        for (let v = 0; v < 3; v++)
          for (let c = 0; c < src.itemSize; c++) dst[w++] = src.array[(t + v) * src.itemSize + c]
    out.setAttribute(name, new Float32BufferAttribute(dst, src.itemSize))
  }
  let start = 0
  for (const k of order) {
    const len = buckets.get(k)!.length * 3
    out.addGroup(start, len, k)
    start += len
  }
  g.dispose()
  return out
}

/**
 * Hip roof, bevelled: eaves rectangle [x0,x1]×[z0,z1] at y = 0, ridge `ridge` long at y = h.
 * Group 0 = paint (slopes and rounded edges), group 1 = bare-wood underside.
 */
export function hipRoofGeometry(x0: number, x1: number, z0: number, z1: number, h: number, ridge: number, bevel: number): BufferGeometry {
  const cx = (x0 + x1) / 2
  const cz = (z0 + z1) / 2
  const verts: Vec3[] = [
    [x0, 0, z1], [x1, 0, z1], [x1, 0, z0], [x0, 0, z0], // A B C D
    [cx - ridge / 2, h, cz], [cx + ridge / 2, h, cz], // R1 R2
  ]
  const faces = [
    [0, 1, 5, 4], // front
    [2, 3, 4, 5], // back
    [3, 0, 4], // left hip
    [1, 2, 5], // right hip
    [0, 3, 2, 1], // underside
  ]
  const g = groupTriangles(bevelledConvex(verts, faces, bevel), (n) => (n.y < -0.98 ? 1 : 0))
  return setWood(g, { grain: [1, 0, 0], seed: 0.61 })
}

/** Square pyramid on a w×d base at y = 0, apex at y = h; bevelled. */
export function pyramidGeometry(w: number, d: number, h: number, bevel: number): BufferGeometry {
  const verts: Vec3[] = [[-w / 2, 0, d / 2], [w / 2, 0, d / 2], [w / 2, 0, -d / 2], [-w / 2, 0, -d / 2], [0, h, 0]]
  const faces = [[0, 1, 4], [1, 2, 4], [2, 3, 4], [3, 0, 4], [0, 3, 2, 1]]
  return setWood(bevelledConvex(verts, faces, bevel), { grain: [0, 1, 0], seed: 0.83 })
}

/* ---------- Applied pieces (windows / doors) ---------- */

function ellipseShape(w: number, h: number): Shape {
  const s = new Shape()
  s.absellipse(0, 0, w / 2, h / 2, 0, Math.PI * 2, false, 0)
  return s
}

function rectShape(w: number, h: number): Shape {
  const s = new Shape()
  s.moveTo(-w / 2, -h / 2)
  s.lineTo(w / 2, -h / 2)
  s.lineTo(w / 2, h / 2)
  s.lineTo(-w / 2, h / 2)
  s.closePath()
  return s
}

/** Rectangle of height `band` topped by a semicircle of radius w/2; origin at the bottom centre. */
function archCapShape(w: number, band: number): Shape {
  const r = w / 2
  const s = new Shape()
  s.moveTo(-r, 0)
  s.lineTo(r, 0)
  s.lineTo(r, band)
  s.absarc(0, band, r, 0, Math.PI, false)
  s.closePath()
  return s
}

/**
 * Extrudes a 2D outline into a piece of thickness `depth` along +z, with a small bevel
 * that stays inside the outline (so the visible size matches the plans).
 */
function extrude(shape: Shape, depth: number, bevel: number): BufferGeometry {
  const g = new ExtrudeGeometry(shape, {
    depth: Math.max(depth - 2 * bevel, 0.1),
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelOffset: -bevel,
    bevelSegments: 2,
    curveSegments: 28,
  })
  g.translate(0, 0, bevel)
  g.deleteAttribute('uv')
  // Vertical grain; the seed comes from each piece's position (geometries are shared).
  return setWood(g, { grain: [0, 1, 0] })
}

/** Caches piece geometries by shape + size, so identical windows share one geometry. */
export class PieceGeometries {
  private cache = new Map<string, BufferGeometry>()
  constructor(private depth: number, private bevel: number) {}

  private get(key: string, make: () => Shape): BufferGeometry {
    let g = this.cache.get(key)
    if (!g) {
      g = extrude(make(), this.depth, this.bevel)
      this.cache.set(key, g)
    }
    return g
  }

  /** Centred on the origin. */
  oval(w: number, h: number) {
    return this.get(`oval:${w}:${h}`, () => ellipseShape(w, h))
  }
  /** Centred on the origin. */
  rect(w: number, h: number) {
    return this.get(`rect:${w}:${h}`, () => rectShape(w, h))
  }
  /** Origin at bottom centre. */
  archCap(w: number, band: number) {
    return this.get(`arch:${w}:${band}`, () => archCapShape(w, band))
  }

  dispose() {
    this.cache.forEach((g) => g.dispose())
    this.cache.clear()
  }
}
