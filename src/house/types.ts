import type { LookName, LookOverrides } from './config/looks'

export type { LookName, LookOverrides }
export type QualitySetting = 'auto' | QualityTier
export type QualityTier = 'low' | 'medium' | 'high'
export type CameraShot = 'front' | 'back' | 'three-quarter' | 'back-three-quarter' | 'top'

export interface HouseSceneProps {
  look?: LookName
  /** Tuning on top of the look (debug GUI, saved presets): any colour, material or post value. */
  overrides?: LookOverrides
  quality?: QualitySetting
  /** Lift the removable roof (maintenance view). */
  roofOpen?: boolean
  /** Shot used when the scene first appears. Use the handle's setCameraShot() to move later. */
  initialShot?: CameraShot
  /** Slow idle rotation. Ignored when the user prefers reduced motion. */
  autoRotate?: boolean
  /** Exposes diagnostics on window.__house. Defaults to true when the URL has ?debug. */
  debug?: boolean
  /** Accessible description of the canvas. */
  ariaLabel?: string
  className?: string
  /** Poster shown until the first frame is drawn. */
  posterSrc?: string
  /** Called once the first frame is on screen. */
  onReady?: () => void
  /** Called when the effective quality tier changes (auto pick or downgrade). */
  onQualityChange?: (tier: QualityTier) => void
}

/** Imperative actions (one-shot), reached through `ref`. Continuous state goes through props. */
export interface HouseHandle {
  /** Eases the camera to a shot. Resolves when the move ends. */
  setCameraShot(shot: CameraShot, opts?: { durationMs?: number }): Promise<void>
  /** Requests a redraw (scene renders on demand). */
  invalidate(): void
}
