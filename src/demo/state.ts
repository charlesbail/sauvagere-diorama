import type { LookName, QualitySetting, SceneMode, WeatherType } from '@/src/house'

/** Time & weather as the demo drives them: live unless a "manual" box is ticked. */
export interface EnvState {
  manualTime: boolean
  time: number
  manualWeather: boolean
  type: WeatherType
  intensity: number
  wind: number
  /** Forced snow cover (0–1), or undefined to let it build and melt with the weather. */
  snow?: number
}
/** Starts at noon (manual time); untick "Time" for the live clock in Vaugneray. */
export const DEFAULT_ENV: EnvState = { manualTime: true, time: 12, manualWeather: false, type: 'clear', intensity: 0.6, wind: 3 }
export const WEATHER: WeatherType[] = ['clear', 'cloudy', 'rain', 'snow', 'fog', 'storm']

/** Demo state shared by the page's controls and the debug GUI. */
export interface SharedState {
  look: LookName
  mode: SceneMode
  roofOpen: boolean
  quality: QualitySetting
  autoRotate: boolean
  /** The 24 h cycle is playing. */
  playing: boolean
  env: EnvState
}
