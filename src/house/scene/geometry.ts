import { BufferGeometry, ExtrudeGeometry, Float32BufferAttribute, Shape } from 'three'

/**
 * Hip roof: eaves rectangle [x0,x1]×[z0,z1] at y = 0, ridge of length `ridge` at y = h,
 * centred, running along x. Group 0 = slopes (paint), group 1 = underside (bare wood).
 */
export function hipRoofGeometry(x0: number, x1: number, z0: number, z1: number, h: number, ridge: number): BufferGeometry {
  const cx = (x0 + x1) / 2
  const cz = (z0 + z1) / 2
  const A = [x0, 0, z1], B = [x1, 0, z1], C = [x1, 0, z0], D = [x0, 0, z0]
  const R1 = [cx - ridge / 2, h, cz], R2 = [cx + ridge / 2, h, cz]
  // All triangles counter-clockwise seen from outside.
  const slopes = [A, B, R2, A, R2, R1, C, D, R1, C, R1, R2, D, A, R1, B, C, R2]
  const under = [A, D, C, A, C, B]
  return flatGeometry([slopes, under])
}

/** Square pyramid on a w×d base at y = 0, apex at y = h. No bottom face (it sits on the tower). */
export function pyramidGeometry(w: number, d: number, h: number): BufferGeometry {
  const A = [-w / 2, 0, d / 2], B = [w / 2, 0, d / 2], C = [w / 2, 0, -d / 2], D = [-w / 2, 0, -d / 2]
  const P = [0, h, 0]
  return flatGeometry([[A, B, P, B, C, P, C, D, P, D, A, P]])
}

/** Non-indexed, flat-shaded geometry; one draw group per list of triangle vertices. */
function flatGeometry(groups: number[][][]): BufferGeometry {
  const g = new BufferGeometry()
  const pos: number[] = []
  let start = 0
  groups.forEach((verts, i) => {
    for (const v of verts) pos.push(v[0], v[1], v[2])
    g.addGroup(start, verts.length, i)
    start += verts.length
  })
  g.setAttribute('position', new Float32BufferAttribute(pos, 3))
  g.computeVertexNormals()
  return g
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
  return g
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
