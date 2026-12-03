/**
 * La Sauvagère — every dimension of the model lives here.
 *
 * Units: 1 = 1 mm. Measured from docs/references/plans/MTM_CharlesMaison.pdf
 * (see PRD §4). World frame: origin at the centre of the base plate's TOP face,
 * +y up, +z = front facade (south), +x = right when looking at the front.
 *
 * Openings are written per facade, in that facade's own 2D frame, exactly as
 * read off the drawing: `x` = centre measured from the facade's LEFT edge as
 * seen from outside, `y` = bottom edge measured from the base-plate top.
 */

export type PaintKey = 'navy' | 'salmon' | 'blue' | 'white'

export type Opening =
  | { kind: 'oval'; x: number; y: number; w: number; h: number; paint: PaintKey }
  | { kind: 'rect'; x: number; y: number; w: number; h: number; paint: PaintKey }
  /** Door with a semicircular top: lower panel in `paint`, top cap (semicircle + band) in `capPaint`. */
  | { kind: 'archDoor'; x: number; y: number; w: number; h: number; capHeight: number; paint: PaintKey; capPaint: PaintKey }

export type FacadeId = 'front' | 'back' | 'left' | 'right' | 'towerFront' | 'towerBack' | 'towerRight'

// Shared sizes (PRD §4.2)
const COLS = [49, 110, 171] as const
const OVAL = { w: 27.5, h: 18, cy: 104 }
const SQUARE = { w: 25, h: 25 }
const DOOR = { w: 25, h: 42 }
const SIDE_COLS = [39, 91] as const // side facades, measured on plans p.6

const oval = (x: number, paint: PaintKey): Opening => ({ kind: 'oval', x, y: OVAL.cy - OVAL.h / 2, w: OVAL.w, h: OVAL.h, paint })
const square = (x: number, y: number, paint: PaintKey): Opening => ({ kind: 'rect', x, y, w: SQUARE.w, h: SQUARE.h, paint })
const door = (x: number, paint: PaintKey): Opening => ({ kind: 'rect', x, y: 0, w: DOOR.w, h: DOOR.h, paint })
const archDoor = (x: number): Opening => ({
  kind: 'archDoor', x, y: 0, w: DOOR.w, h: DOOR.h,
  capHeight: 15, // semicircle r = 12.5 + 2.5 mm band (plans p.4)
  paint: 'salmon', capPaint: 'navy',
})
const towerOval = (paint: PaintKey): Opening => ({ kind: 'oval', x: 25, y: 104 - 27.5 / 2, w: 18, h: 27.5, paint })

const UPPER_SQ_Y = 58.5
const LOWER_SQ_Y = 17.5

export const houseConfig = {
  /** Margin of base plate around house + tower. */
  base: { margin: 20, thickness: 20 },

  body: { width: 220, depth: 130, height: 130, wall: 5 },

  roof: {
    /** Hip roof: eaves on the full body footprint, no overhang. */
    height: 50,
    /** Ridge length, centred, running along the width (x). */
    ridge: 50,
    /** Bare-wood plug under the roof that sits inside the walls (plans p.5). */
    plugThickness: 5,
    /** How far the roof travels when lifted (liftRoof). */
    liftHeight: 90,
    liftTiltDeg: 6,
  },

  /** x measured from the body's left edge (front view). Mid-depth (side views p.6). */
  chimneys: [
    { x0: 37, x1: 62, top: 195, size: 25, paint: 'salmon' as PaintKey },
    { x0: 158, x1: 183, top: 195, size: 25, paint: 'blue' as PaintKey },
  ],

  /** Touches the body's right side, flush with the front facade (side views p.6). */
  tower: { width: 50, depth: 50, height: 160, pyramidHeight: 60 },

  /** Back facade, x measured from the back facade's left edge (as seen from the back). */
  slot: { x0: 75, x1: 145, y0: 66, y1: 76 },

  /** Applied painted pieces (PRD §4.2). */
  openingDepth: 5,
  openingBevel: 0.6,

  openings: {
    front: [
      oval(COLS[0], 'salmon'), oval(COLS[1], 'blue'), oval(COLS[2], 'salmon'),
      square(COLS[0], UPPER_SQ_Y, 'blue'), square(COLS[1], UPPER_SQ_Y, 'white'), square(COLS[2], UPPER_SQ_Y, 'navy'),
      door(COLS[0], 'navy'), archDoor(COLS[1]), door(COLS[2], 'blue'),
    ],
    back: [
      oval(COLS[0], 'salmon'), oval(COLS[1], 'blue'), oval(COLS[2], 'white'),
      door(COLS[0], 'navy'), archDoor(COLS[1]), door(COLS[2], 'blue'),
    ],
    // West facade (plans p.6, RIGHT-hand drawing). Seen from outside, its left edge is the back corner.
    left: [
      oval(SIDE_COLS[0], 'white'), oval(SIDE_COLS[1], 'blue'),
      square(SIDE_COLS[0], UPPER_SQ_Y, 'salmon'), square(SIDE_COLS[1], UPPER_SQ_Y, 'navy'),
      square(SIDE_COLS[0], LOWER_SQ_Y, 'blue'), square(SIDE_COLS[1], LOWER_SQ_Y, 'white'),
    ],
    // East facade (plans p.6, LEFT-hand drawing). Its front 50 mm is hidden by the tower,
    // so only the back column (x = 91 from the front corner) exists.
    right: [
      oval(SIDE_COLS[1], 'white'),
      square(SIDE_COLS[1], UPPER_SQ_Y, 'salmon'),
      square(SIDE_COLS[1], LOWER_SQ_Y, 'blue'),
    ],
    towerFront: [towerOval('blue')],
    towerBack: [towerOval('blue')],
    towerRight: [towerOval('salmon')],
  } satisfies Record<FacadeId, Opening[]>,

  /** Electronics placeholders, visible when the roof is lifted (plans p.3). */
  interior: {
    printer: { x0: 22, x1: 134, height: 65, depth: 57 },
    esp32: { x0: 146, x1: 198, height: 28, depth: 13 },
  },
}

export type HouseConfig = typeof houseConfig
