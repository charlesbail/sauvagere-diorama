import type { ReactNode } from 'react'
import type { LookName, LookOverrides } from './config/looks'
import type { Conditions, SceneMode, Weather, WeatherType } from './config/environment'
import type { PaperParams, PrintOptions } from './config/paper'

export type { Conditions, LookName, LookOverrides, PaperParams, PrintOptions, SceneMode, Weather, WeatherType }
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
  /** `diorama` (default: small island with trees and grass) or `studio` (object on a seamless backdrop). */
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
  /** Default paper-ticket settings for every print (each printMessage call can override them). */
  paper?: PrintOptions
  /** Camera field of view in degrees (narrow = more miniature). Default 25. */
  fov?: number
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
  /** Diorama scenery options. `props: false` hides the built-in trees, rocks, bushes, grass and flowers (the island stays). */
  scenery?: SceneryOptions
  /** Extra three.js content rendered inside the canvas (R3F elements); `useSceneEnv()` gives it the scene's environment. */
  children?: ReactNode
}

export interface SceneryOptions {
  /** Built-in procedural props on the island. Default true. */
  props?: boolean
}

/** Imperative actions (one-shot), reached through `ref`. Continuous state goes through props. */
export interface HouseHandle {
  /** Eases the camera to a shot. Resolves when the move ends. */
  setCameraShot(shot: CameraShot, opts?: { durationMs?: number }): Promise<void>
  /** Requests a redraw (scene renders on demand). */
  invalidate(): void
  /**
   * Prints a message on a paper ticket coming out of the back slot (PRD §7).
   * Resolves when the animation ends. Calls queue up; safe to call before the 3D has loaded.
   */
  printMessage(text: string, opts?: PrintOptions): Promise<void>
  /** Pauses / resumes the running print animation. */
  setPrintPaused(paused: boolean): void
  /** Removes the current ticket (and cancels a running print). */
  clearTicket(): void
}
