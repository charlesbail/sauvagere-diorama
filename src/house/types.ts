import type { LookName, LookOverrides } from './config/looks'
import type { Conditions, SceneMode, Weather, WeatherType } from './config/environment'

export type { Conditions, LookName, LookOverrides, SceneMode, Weather, WeatherType }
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
  /** `studio` (object on a seamless backdrop) or `diorama` (small island with trees and grass). */
  mode?: SceneMode
  /**
   * Time of day: hours (0–24) on the clock in Vaugneray, or an absolute Date.
   * Omitted → the current time in Vaugneray (updates every minute).
   */
  time?: number | Date
  /** Weather to show. Omitted → live weather for Vaugneray (when `live`), else clear. */
  weather?: Weather
  /** Fetch live weather from Open-Meteo when `weather` is omitted. Default true. */
  live?: boolean
  /** Reports the conditions in use (time, weather and where they come from). */
  onConditions?: (c: Conditions) => void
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
