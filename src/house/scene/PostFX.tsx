import { useEffect, useMemo } from 'react'
import { HalfFloatType, Uniform, Vector3 } from 'three'
import type { Object3D } from 'three'
import { useFrame, useThree } from '@react-three/fiber'
import {
  BloomEffect,
  DepthOfFieldEffect,
  Effect,
  EffectComposer,
  EffectPass,
  FXAAEffect,
  KernelSize,
  NormalPass,
  RenderPass,
  SMAAEffect,
  SMAAPreset,
  SSAOEffect,
  TiltShiftEffect,
  ToneMappingEffect,
  ToneMappingMode,
} from 'postprocessing'
import type { PostParams } from '../config/looks'
import type { TierSettings } from './quality'
import { TARGET } from './shots'
import type { EnvController } from './env/controller'

/*
 * PRD §5.3, built on `postprocessing` directly (the @react-three/postprocessing wrapper pulls in
 * n8ao, ~85 KB gzipped, even when unused):
 *   render → [SSAO + bloom] → [depth of field + tone mapping + grade/grain] → [anti-aliasing]
 * One convolution effect per pass, as postprocessing requires.
 * The chain is rebuilt only when the tier (or an effect's on/off switch) changes; look values update effects in place.
 */
const TILT_FEATHER = 0.4

/** Objects left out of the normal pre-pass (SSAO input), e.g. shader-driven particles. */
export const NO_NORMALS = new Set<Object3D>()

export function PostFX({ tier, post, env }: { tier: TierSettings; post: PostParams; env: EnvController }) {
  const gl = useThree((s) => s.gl)
  const scene = useThree((s) => s.scene)
  const camera = useThree((s) => s.camera)
  const size = useThree((s) => s.size)
  const dpr = useThree((s) => s.viewport.dpr)
  const invalidate = useThree((s) => s.invalidate)
  const kernel = post.dof.blur < 0.1 ? KernelSize.SMALL : post.dof.blur < 0.25 ? KernelSize.MEDIUM : KernelSize.LARGE

  // Effects the tier runs, minus the ones switched off in the look (GUI).
  const useAo = post.ao.enabled === false ? false : tier.ao
  const useDof = post.dof.enabled === false ? 'none' : tier.dof
  const useBloom = post.bloom.enabled !== false && tier.bloom

  const chain = useMemo(() => {
    const composer = new EffectComposer(gl, { frameBufferType: HalfFloatType, multisampling: 0 })
    composer.addPass(new RenderPass(scene, camera))

    let ssao: SSAOEffect | null = null
    if (useAo) {
      const normalPass = new NormalPass(scene, camera)
      // Particles use custom vertex shaders the normal override material can't run: hide them.
      const render = normalPass.render.bind(normalPass)
      normalPass.render = (...args: Parameters<NormalPass['render']>) => {
        NO_NORMALS.forEach((o) => (o.visible = false))
        render(...args)
        NO_NORMALS.forEach((o) => (o.visible = true))
      }
      composer.addPass(normalPass)
      ssao = new SSAOEffect(camera, normalPass.texture, {
        samples: useAo === 'half' ? 9 : 16,
        rings: useAo === 'half' ? 4 : 7,
        radius: 0.08,
        luminanceInfluence: 0.45,
        bias: 0.02,
        worldDistanceThreshold: 4000,
        worldDistanceFalloff: 1000,
        resolutionScale: useAo === 'half' ? 0.5 : 1,
        depthAwareUpsampling: true,
      })
    }
    const bloom = useBloom ? new BloomEffect({ mipmapBlur: true, luminanceSmoothing: 0.2 }) : null
    const first: Effect[] = []
    if (ssao) first.push(ssao)
    if (bloom) first.push(bloom)
    if (first.length) composer.addPass(new EffectPass(camera, ...first))

    const tilt = useDof === 'tiltshift' ? new TiltShiftEffect({ feather: TILT_FEATHER, kernelSize: kernel, resolutionScale: 0.5 }) : null
    const bokeh = useDof === 'bokeh' ? new DepthOfFieldEffect(camera, { resolutionScale: 0.5 }) : null
    if (bokeh) bokeh.target = new Vector3(...TARGET)
    const grade = new PaperGradeEffect()
    const tone = new ToneMappingEffect({ mode: ToneMappingMode.NEUTRAL })
    const dofEffects: Effect[] = []
    if (tilt) dofEffects.push(tilt)
    if (bokeh) dofEffects.push(bokeh)
    composer.addPass(new EffectPass(camera, ...dofEffects, tone, grade))

    const aa = tier.aa === 'smaa' ? new SMAAEffect({ preset: SMAAPreset.MEDIUM }) : new FXAAEffect()
    composer.addPass(new EffectPass(camera, aa))

    return { composer, ssao, bloom, tilt, bokeh, grade }
  }, [gl, scene, camera, tier, kernel, useAo, useDof, useBloom])

  useEffect(() => () => chain.composer.dispose(), [chain])

  useEffect(() => {
    chain.composer.setSize(size.width, size.height, false)
    invalidate()
  }, [chain, size, dpr, invalidate])

  // Look values → effects (no rebuild).
  useEffect(() => {
    const { ssao, bloom, tilt, bokeh } = chain
    if (ssao) {
      ssao.intensity = post.ao.intensity * 10
      ssao.ssaoMaterial.worldProximityThreshold = post.ao.radius
      ssao.ssaoMaterial.worldProximityFalloff = post.ao.radius * post.ao.falloff * 0.5
    }
    if (bloom) bloom.luminanceMaterial.threshold = post.bloom.threshold
    // Mask is in NDC (-1..1 vertically); focusArea is the half-height incl. feather.
    if (tilt) tilt.focusArea = post.dof.band + TILT_FEATHER
    if (bokeh) {
      bokeh.cocMaterial.worldFocusRange = post.dof.focusRange
      bokeh.bokehScale = post.dof.bokehScale
    }
    invalidate()
  }, [chain, post, invalidate])

  // Priority 1: the composer takes over rendering from R3F. Time of day and weather shift
  // the look's grade, and the night windows bloom a little more.
  useFrame((_, dt) => {
    chain.grade.set(post, env.grade)
    if (chain.bloom) chain.bloom.intensity = post.bloom.intensity + env.night * 0.6
    chain.composer.render(dt)
  }, 1)
  return null
}

/* ---------- Colour grade + vignette + paper grain, in a single effect ---------- */

const GRADE_FRAG = /* glsl */ `
uniform float uTemperature;
uniform float uTint;
uniform float uSaturation;
uniform float uContrast;
uniform float uBrightness;
uniform float uVignette;
uniform float uGrain;
uniform float uGrainSize;

float gHash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float gNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(gHash(i), gHash(i + vec2(1, 0)), f.x), mix(gHash(i + vec2(0, 1)), gHash(i + vec2(1, 1)), f.x), f.y);
}

void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  // Grade in a perceptual space.
  vec3 c = pow(max(inputColor.rgb, 0.0), vec3(1.0 / 2.2));
  c *= vec3(1.0 + uTemperature * 0.08, 1.0 + uTint * 0.05, 1.0 - uTemperature * 0.08);
  c += uBrightness * 0.1;
  c = (c - 0.5) * (1.0 + uContrast) + 0.5;
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(l), c, 1.0 + uSaturation);

  vec2 d = (uv - 0.5) * vec2(resolution.x / resolution.y, 1.0);
  c *= mix(1.0, smoothstep(1.05, 0.25, length(d)), uVignette);

  // Static paper grain: fine speckle + soft fibrous blotches (risograph-like).
  vec2 px = uv * resolution / uGrainSize;
  float n = gHash(floor(px)) * 0.6 + gNoise(px * 0.18) * 0.4;
  c *= 1.0 + (n - 0.5) * uGrain * 2.0;

  outputColor = vec4(pow(max(c, 0.0), vec3(2.2)), inputColor.a);
}
`

const GRADE_UNIFORMS = ['uTemperature', 'uTint', 'uSaturation', 'uContrast', 'uBrightness', 'uVignette', 'uGrain', 'uGrainSize'] as const

class PaperGradeEffect extends Effect {
  constructor() {
    super('PaperGradeEffect', GRADE_FRAG, { uniforms: new Map<string, Uniform>(GRADE_UNIFORMS.map((k) => [k, new Uniform(0)])) })
  }
  /** Look values plus environment offsets (time of day, weather). */
  set(p: PostParams, o: { temperature: number; saturation: number; contrast: number; brightness: number }) {
    const u = (k: (typeof GRADE_UNIFORMS)[number], v: number) => (this.uniforms.get(k)!.value = v)
    u('uTemperature', p.grade.temperature + o.temperature)
    u('uTint', p.grade.tint)
    u('uSaturation', p.grade.saturation + o.saturation)
    u('uContrast', p.grade.contrast + o.contrast)
    u('uBrightness', p.grade.brightness + o.brightness)
    u('uVignette', p.grade.vignette)
    u('uGrain', p.grain.amount)
    u('uGrainSize', p.grain.size)
  }
}
