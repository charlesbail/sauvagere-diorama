import { Color, MeshStandardMaterial } from 'three'
import type { IUniform, WebGLProgramParametersWithUniforms } from 'three'
import type { Finish, WoodParams } from '../config/looks'

/**
 * Procedural wood / paint for MeshStandardMaterial (no textures, PRD §5.1).
 *
 * Geometry tells the shader how the wood is cut, through two optional attributes:
 *   aWood = (grain direction xyz in object space, seed)  — seed 0 → derived from the mesh position
 *   aPly  = (ply stacking axis xyz, offset of the panel face along it) — zero → no ply edges
 * Finishes: bare = clear-varnished wood, paint = matte paint over wood (grain faintly through),
 * plastic = plain colour.
 */

export type WoodUniforms = {
  uGrainColor: IUniform<Color>
  uGrainScale: IUniform<number>
  uGrainContrast: IUniform<number>
  uPaintGrain: IUniform<number>
  uBrush: IUniform<number>
  uVariation: IUniform<number>
  uBump: IUniform<number>
  uPly: IUniform<number>
  /** Snow cap on upward faces (0–1), driven by the weather. */
  uSnow: IUniform<number>
  /** Rain wetness (0–1): darker, glossier upward faces. */
  uWet: IUniform<number>
}

export function createWoodUniforms(): WoodUniforms {
  return {
    uGrainColor: { value: new Color() },
    uGrainScale: { value: 0.3 },
    uGrainContrast: { value: 0.3 },
    uPaintGrain: { value: 0.1 },
    uBrush: { value: 0.3 },
    uVariation: { value: 0.3 },
    uBump: { value: 0.25 },
    uPly: { value: 1.6 },
    uSnow: { value: 0 },
    uWet: { value: 0 },
  }
}

export function applyWoodParams(u: WoodUniforms, p: WoodParams) {
  u.uGrainColor.value.set(p.grainColor)
  u.uGrainScale.value = p.grainScale
  u.uGrainContrast.value = p.grainContrast
  u.uPaintGrain.value = p.paintGrain
  u.uBrush.value = p.brush
  u.uVariation.value = p.variation
  u.uBump.value = p.bump
  u.uPly.value = p.plyThickness
}

const FINISH: Record<Finish, number> = { bare: 0, paint: 1, plastic: 2 }

/** Detail level: 0 = low tier (no fibres, no relief), 1 = full. */
export function createWoodMaterial(shared: WoodUniforms, detail: 0 | 1): MeshStandardMaterial {
  const m = new MeshStandardMaterial()
  const finish = { value: 0 }
  m.userData.finish = finish
  m.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms) => {
    Object.assign(shader.uniforms, shared, { uFinish: finish })
    shader.defines = { ...shader.defines, WOOD_DETAIL: detail }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERT_PARS}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERT_MAIN}`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAG_PARS}`)
      // Vertex colours first (three applies them after the map), so snow and wetness land on top.
      .replace('#include <color_fragment>', '')
      .replace('#include <map_fragment>', `#include <color_fragment>\n${FRAG_COLOR}\n#include <map_fragment>`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${FRAG_ROUGH}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${FRAG_NORMAL}`)
  }
  // Every wood material shares one program per detail level.
  m.customProgramCacheKey = () => `wood-${detail}`
  return m
}

export function setFinish(m: MeshStandardMaterial, f: Finish) {
  ;(m.userData.finish as { value: number }).value = FINISH[f]
}

const VERT_PARS = /* glsl */ `
attribute vec4 aWood;
attribute vec4 aPly;
varying vec3 vWoodPos;
varying vec3 vWoodNormal;
varying vec3 vGrainDir;
varying vec4 vPly;
varying float vSeed;
varying vec3 vWorldN;
float woodHash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
`

const VERT_MAIN = /* glsl */ `
  vWoodPos = position;
  vWoodNormal = objectNormal;
  vGrainDir = aWood.xyz;
  vPly = aPly;
  vWorldN = normalize(mat3(modelMatrix) * objectNormal);
  // Seed from the attribute, or from where the mesh sits (shared geometries such as windows).
  vSeed = aWood.w > 0.0 ? aWood.w : woodHash13(modelMatrix[3].xyz + 0.37);
`

const FRAG_PARS = /* glsl */ `
uniform vec3 uGrainColor;
uniform float uGrainScale;
uniform float uGrainContrast;
uniform float uPaintGrain;
uniform float uBrush;
uniform float uVariation;
uniform float uBump;
uniform float uPly;
uniform float uFinish;
uniform float uSnow;
uniform float uWet;
varying vec3 vWorldN;
varying vec3 vWoodPos;
varying vec3 vWoodNormal;
varying vec3 vGrainDir;
varying vec4 vPly;
varying float vSeed;

float wHash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float wNoise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(wHash(i), wHash(i + vec3(1, 0, 0)), f.x), mix(wHash(i + vec3(0, 1, 0)), wHash(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(wHash(i + vec3(0, 0, 1)), wHash(i + vec3(1, 0, 1)), f.x), mix(wHash(i + vec3(0, 1, 1)), wHash(i + vec3(1, 1, 1)), f.x), f.y),
    f.z);
}
vec3 woodPerturb(vec3 pos, vec3 n, float h, float faceDir) {
  vec3 sx = dFdx(pos);
  vec3 sy = dFdy(pos);
  vec2 dh = vec2(dFdx(h), dFdy(h));
  vec3 r1 = cross(sy, n);
  vec3 r2 = cross(n, sx);
  float det = dot(sx, r1) * faceDir;
  vec3 grad = sign(det) * (dh.x * r1 + dh.y * r2);
  return normalize(abs(det) * n - grad);
}
`

/* Runs before map_fragment: computes the wood pattern once and tints diffuseColor. */
const FRAG_COLOR = /* glsl */ `
  float woodH = 0.0;
  float woodRough = 0.0;
  {
    vec3 g = length(vGrainDir) > 0.5 ? normalize(vGrainDir) : vec3(0.0, 1.0, 0.0);
    vec3 ref = abs(g.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
    vec3 u = normalize(cross(g, ref));
    vec3 v = cross(g, u);
    vec3 p = vWoodPos + vSeed * vec3(137.0, 59.0, 91.0);
    float along = dot(p, g);
    float a1 = dot(p, u);
    float a2 = dot(p, v);
    // Pixel footprint in mm: fades detail that would alias.
    float px = length(fwidth(vWoodPos));

    // Growth rings cut flat: wavy bands across the board, stretched along the grain.
    float warp = wNoise(vec3(a1 * 0.045, along * 0.0045, a2 * 0.045)) * 2.0
               + wNoise(vec3(a1 * 0.14, along * 0.012, a2 * 0.14)) * 0.6;
    float fr = fract((a1 + a2 * 0.55) * uGrainScale + warp * 2.2);
    float late = smoothstep(0.55, 0.96, fr) * (1.0 - smoothstep(0.96, 1.0, fr));
    late *= 1.0 - smoothstep(0.6, 1.6, px * uGrainScale * 3.0);
    float fib = 0.5;
    #if WOOD_DETAIL == 1
      fib = mix(wNoise(vec3(a1 * 1.7, along * 0.05, a2 * 1.7)), 0.5, smoothstep(0.25, 0.7, px));
    #endif
    float grain = clamp(late * 0.85 + (fib - 0.5) * 0.4 + 0.08, 0.0, 1.0);

    // Plywood edges: plies stacked along the panel's thickness axis.
    float ply = 0.0;
    float plyShade = 1.0;
    if (length(vPly.xyz) > 0.5 && abs(dot(normalize(vWoodNormal), vPly.xyz)) < 0.35) {
      float t = (dot(vWoodPos, vPly.xyz) - vPly.w) / uPly;
      float layer = fract(t);
      // Fade the whole ply pattern before it aliases (a ply spans < ~3 px).
      float vis = 1.0 - smoothstep(0.2, 0.45, px / uPly);
      float glue = (1.0 - smoothstep(0.0, 0.14, min(layer, 1.0 - layer))) * vis;
      float alt = mod(floor(t), 2.0) * vis;
      plyShade = mix(1.0, 0.93, alt) * (1.0 - 0.25 * glue);
      ply = glue;
    }

    float tone = 1.0 + (vSeed - 0.5) * 0.1 * uVariation;
    vec3 c = diffuseColor.rgb;
    if (uFinish < 0.5) {
      // Bare, clear-varnished wood.
      c = mix(c * 1.03, uGrainColor, grain * uGrainContrast * 1.4);
      c *= tone * plyShade;
      woodH = (-late * 0.7 + (fib - 0.5) * 0.5 - ply * 0.8);
      woodRough = late * 0.08;
    } else if (uFinish < 1.5) {
      // Matte paint brushed along the grain; wood shows faintly where it is thin.
      float brush = wNoise(vec3(a1 * 0.8, along * 0.018, a2 * 0.8)) - 0.5;
      float blot = wNoise(p * 0.025) - 0.5;
      c *= (1.0 - uPaintGrain * grain) * (1.0 + uBrush * (0.14 * brush + 0.06 * blot));
      c *= tone * mix(1.0, plyShade, 0.35);
      woodH = brush * 0.6 * uBrush - late * 0.4 * uPaintGrain * 4.0 - ply * 0.3;
      woodRough = brush * 0.08 * uBrush;
    }
    // Weather on upward faces: rain wetness, then a snow cap with a soft, uneven edge.
    float up = normalize(vWorldN).y;
    float wetUp = uWet * clamp(0.35 + 0.65 * up, 0.0, 1.0);
    c *= 1.0 - 0.2 * wetUp;
    woodRough -= 0.3 * wetUp;
    if (uSnow > 0.001) {
      // Broad, smooth patches; steep faces (pyramid, walls) stay bare.
      float sn = wNoise(vWoodPos * 0.022) * 0.75 + wNoise(vWoodPos * 0.09) * 0.25;
      float cover = smoothstep(0.5, 0.56, up + (sn - 0.5) * 0.3 - (1.0 - uSnow) * 1.3);
      c = mix(c, vec3(0.9, 0.93, 0.97), cover);
      woodRough = mix(woodRough, 0.25, cover);
      woodH = mix(woodH, (sn - 0.5) * 2.0, cover);
    }
    diffuseColor.rgb = c;
    #if WOOD_DETAIL == 0
      woodH = 0.0;
    #endif
    woodH *= uBump;
  }
`

const FRAG_ROUGH = /* glsl */ `
  roughnessFactor = clamp(roughnessFactor + woodRough, 0.04, 1.0);
`

const FRAG_NORMAL = /* glsl */ `
  #if WOOD_DETAIL == 1
    // Unconditional: derivatives must not sit in a non-uniform branch.
    normal = woodPerturb(-vViewPosition, normal, woodH, faceDirection);
  #endif
`
