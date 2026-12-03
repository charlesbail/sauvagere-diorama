import type { QualityTier } from '../types'

export interface TierSettings {
  /** Max device pixel ratio. */
  dpr: number
  shadowMapSize: number
  contactShadows: boolean
  antialias: boolean
}

/** PRD §5.5. AO / DOF flags join these in M2. */
export const TIERS: Record<QualityTier, TierSettings> = {
  low: { dpr: 1.5, shadowMapSize: 1024, contactShadows: false, antialias: false },
  medium: { dpr: 2, shadowMapSize: 1024, contactShadows: true, antialias: true },
  high: { dpr: 2, shadowMapSize: 2048, contactShadows: true, antialias: true },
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
