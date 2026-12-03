/**
 * Public entry of the La Sauvagère 3D module. Safe to import anywhere: it pulls in no
 * three.js code. The 3D chunk loads on demand when <HouseScene /> mounts.
 *
 *   const house = useRef<HouseHandle>(null)
 *   <HouseScene ref={house} look="plans" roofOpen={open} className="h-[60dvh]" />
 *   house.current?.setCameraShot('back-three-quarter')
 */
export { HouseScene } from './HouseScene'
export type { CameraShot, HouseHandle, HouseSceneProps, LookName, LookOverrides, QualitySetting, QualityTier } from './types'
export { houseConfig } from './config/houseConfig'
export { looks, palette, resolveLook } from './config/looks'
