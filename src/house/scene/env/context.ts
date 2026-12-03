import { createContext, useContext } from 'react'
import type { EnvController } from './controller'
import type { TierSettings } from '../quality'

/*
 * What scenery inside the canvas needs from the scene: the environment controller (its wood
 * uniforms carry the look's grain, snow and wetness), the wood detail level and the quality tier.
 * Provided by HouseCanvas around extra scene content (`children`).
 */
export interface SceneEnv {
  env: EnvController
  detail: 0 | 1
  tier: TierSettings
}

export const SceneEnvContext = createContext<SceneEnv | null>(null)

export function useSceneEnv(): SceneEnv {
  const v = useContext(SceneEnvContext)
  if (!v) throw new Error('useSceneEnv() must be used inside <HouseScene>')
  return v
}
