import type { FacadeId, HouseConfig } from './houseConfig'

/** World-space boxes derived from houseConfig. Pure math, no three.js. */
export interface Layout {
  base: { width: number; depth: number; thickness: number }
  body: { x0: number; x1: number; z0: number; z1: number; height: number; wall: number }
  tower: { x0: number; x1: number; z0: number; z1: number; height: number; pyramidHeight: number }
  /**
   * Facade frames. Pieces are built in a local 2D frame (x right, y up, z out of the wall),
   * then placed at `origin` and rotated by `rotY` about +y.
   */
  facades: Record<FacadeId, { origin: [number, number, number]; rotY: number; width: number }>
  /** Overall bounds of house + tower + roof, for camera framing. */
  bounds: { min: [number, number, number]; max: [number, number, number] }
}

export function computeLayout(c: HouseConfig): Layout {
  const { margin, thickness } = c.base
  const totalW = c.body.width + c.tower.width
  const base = { width: totalW + 2 * margin, depth: c.body.depth + 2 * margin, thickness }

  const x0 = -totalW / 2
  const body = {
    x0,
    x1: x0 + c.body.width,
    z0: -c.body.depth / 2,
    z1: c.body.depth / 2,
    height: c.body.height,
    wall: c.body.wall,
  }
  const tower = {
    x0: body.x1,
    x1: body.x1 + c.tower.width,
    z0: body.z1 - c.tower.depth, // flush with the front facade
    z1: body.z1,
    height: c.tower.height,
    pyramidHeight: c.tower.pyramidHeight,
  }

  const H = Math.PI / 2
  const facades: Layout['facades'] = {
    front: { origin: [body.x0, 0, body.z1], rotY: 0, width: c.body.width },
    back: { origin: [body.x1, 0, body.z0], rotY: Math.PI, width: c.body.width },
    left: { origin: [body.x0, 0, body.z0], rotY: -H, width: c.body.depth },
    right: { origin: [body.x1, 0, body.z1], rotY: H, width: c.body.depth },
    towerFront: { origin: [tower.x0, 0, tower.z1], rotY: 0, width: c.tower.width },
    towerBack: { origin: [tower.x1, 0, tower.z0], rotY: Math.PI, width: c.tower.width },
    towerRight: { origin: [tower.x1, 0, tower.z1], rotY: H, width: c.tower.width },
  }

  const top = Math.max(c.body.height + c.roof.height, ...c.chimneys.map((ch) => ch.top), tower.height + tower.pyramidHeight)
  return {
    base,
    body,
    tower,
    facades,
    bounds: { min: [-base.width / 2, -thickness, -base.depth / 2], max: [base.width / 2, top, base.depth / 2] },
  }
}
