import type { QualityTier } from '../types'

export interface TierSettings {
  /** Max device pixel ratio. */
  dpr: number
  shadowMapSize: number
  /** Soft contact shadow under the base (used when AO is off). */
  contactShadows: boolean
  /** Wood shader detail: 0 = flat grain only, 1 = fibres + relief. */
  woodDetail: 0 | 1
  /** Studio environment light (soft reflections on bevels). */
  envLight: boolean
  ao: false | 'half' | 'full'
  dof: 'none' | 'tiltshift' | 'bokeh'
  bloom: boolean
  aa: 'fxaa' | 'smaa'
  /** Frame rate for ambient animation (clouds, rain, grass) when nothing else moves. */
  ambientFps: number
  /** Max rain drops / snow flakes. */
  precip: { rain: number; snow: number }
  /** Diorama grass blades and flowers. */
  diorama: { grass: number; flowers: number }
}

/** PRD §5.5. */
export const TIERS: Record<QualityTier, TierSettings> = {
  low: { dpr: 1.5, shadowMapSize: 1024, contactShadows: true, woodDetail: 0, envLight: false, ao: false, dof: 'none', bloom: false, aa: 'fxaa', ambientFps: 24, precip: { rain: 350, snow: 260 }, diorama: { grass: 0, flowers: 40 } },
  medium: { dpr: 2, shadowMapSize: 1024, contactShadows: false, woodDetail: 1, envLight: true, ao: 'half', dof: 'tiltshift', bloom: false, aa: 'smaa', ambientFps: 30, precip: { rain: 800, snow: 520 }, diorama: { grass: 1100, flowers: 70 } },
  high: { dpr: 2, shadowMapSize: 2048, contactShadows: false, woodDetail: 1, envLight: true, ao: 'full', dof: 'bokeh', bloom: true, aa: 'smaa', ambientFps: 60, precip: { rain: 1600, snow: 900 }, diorama: { grass: 2200, flowers: 110 } },
}

export const LOWER: Record<QualityTier, QualityTier> = { high: 'medium', medium: 'low', low: 'low' }

/**
 * Picks a starting tier from what the browser tells us. Cheap and synchronous; the runtime
 * fps monitor steps it down if the guess was too optimistic.
 */
export function detectTier(): QualityTier {
  if (typeof window === 'undefined') return 'medium'
  const nav = navigator as Navigator & { deviceMemory?: number }
  const cores = nav.hardwareConcurrency ?? 4
  const memory = nav.deviceMemory ?? 4
  const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false
  const gpu = gpuName()

  if (/swiftshader|llvmpipe|software|basic render/i.test(gpu)) return 'low'
  if (memory <= 2 || cores <= 4) return 'low'
  if (coarse) {
    // Phones and tablets: medium by default; recent Apple GPUs and flagship Adreno can take high.
    if (/apple gpu|adreno \(tm\) (7[3-9]\d|8\d\d)/i.test(gpu) && memory >= 6) return 'high'
    return 'medium'
  }
  if (/intel/i.test(gpu) && !/arc|iris xe/i.test(gpu)) return 'medium'
  return 'high'
}

function gpuName(): string {
  try {
    const c = document.createElement('canvas')
    const gl = c.getContext('webgl2') ?? c.getContext('webgl')
    if (!gl) return 'software'
    const ext = gl.getExtension('WEBGL_debug_renderer_info')
    const name = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER))
    gl.getExtension('WEBGL_lose_context')?.loseContext()
    return name
  } catch {
    return ''
  }
}
