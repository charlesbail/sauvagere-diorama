/**
 * Public entry of the La Sauvagère 3D module. Safe to import anywhere: it pulls in no
 * three.js code. The 3D chunk loads on demand when <HouseScene /> mounts.
 *
 *   const house = useRef<HouseHandle>(null)
 *   <HouseScene ref={house} look="plans" roofOpen={open} className="h-[60dvh]" />
 *   house.current?.setCameraShot('back-three-quarter')
 *   await house.current?.printMessage('Bonjour !', { endMode: 'stay' })
 */
export { HouseScene } from './HouseScene'
export type { CameraShot, Conditions, HouseHandle, HouseSceneProps, LookName, LookOverrides, PaperParams, PrintOptions, QualitySetting, QualityTier, SceneMode, TicketEnd, Weather, WeatherType } from './types'
export { PLACE, dateAtLocalHours, localHours, sunPosition, weatherFromOpenMeteo } from './config/environment'
export { fetchLiveWeather, useLiveConditions } from './live'
export { houseConfig } from './config/houseConfig'
export { looks, palette, resolveLook } from './config/looks'
export { DEFAULT_PAPER, SAMPLE_MESSAGES } from './config/paper'
