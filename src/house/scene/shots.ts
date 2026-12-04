import type { CameraShot } from '../types'

/** Narrow lens for the near-isometric miniature look (PRD §5.4). */
export const FOV = 25

/** Point the camera orbits around (mm). Roughly the centre of the model's height. */
export const TARGET: [number, number, number] = [0, 78, 0]

/** Half extents used to frame the whole island in any aspect ratio (mm). */
export const FRAME = { halfWidth: 330, halfHeight: 225 }

/**
 * Shots as spherical coordinates around TARGET. `azimuth` 0 = looking at the front (+z),
 * positive turns towards +x. `polar` is measured from straight up. `zoom` multiplies the
 * distance that fits the model in the viewport.
 */
export const SHOTS: Record<CameraShot, { azimuth: number; polar: number; zoom: number }> = {
  front: { azimuth: 0, polar: deg(80), zoom: 1.05 },
  back: { azimuth: Math.PI, polar: deg(80), zoom: 1.05 },
  'three-quarter': { azimuth: deg(-38), polar: deg(64), zoom: 1 },
  'back-three-quarter': { azimuth: deg(180 + 35), polar: deg(66), zoom: 0.95 },
  top: { azimuth: deg(-30), polar: deg(20), zoom: 1.15 },
}

function deg(d: number) {
  return (d * Math.PI) / 180
}

/** Distance at which the framed model fits a viewport of the given aspect. */
export function fitDistance(aspect: number, fovDeg = FOV): number {
  const t = Math.tan(((fovDeg / 2) * Math.PI) / 180)
  return Math.max(FRAME.halfHeight / t, FRAME.halfWidth / (t * aspect))
}
