import { BufferGeometry, Color, Float32BufferAttribute, Vector2, type Texture } from 'three'
import { palette } from '@/src/house/config/looks'

/*
 * "Recoloured" look: each vertex takes the colour of the 3dgarden atlas under its UV, then that
 * colour is moved onto the house palette by hue family (greens → sage/moss/teal, oranges →
 * salmon/mustard, browns → bare wood, greys → stone…), keeping some of its light/dark variation.
 * The result is baked as vertex colours and drawn with the painted-wood material.
 */

const atlasCache = new WeakMap<object, { w: number; h: number; data: Uint8ClampedArray }>()

function atlasPixels(tex: Texture) {
  const img = tex.image as CanvasImageSource & { width: number; height: number }
  let a = atlasCache.get(img)
  if (!a) {
    const c = document.createElement('canvas')
    c.width = img.width
    c.height = img.height
    const ctx = c.getContext('2d', { willReadFrequently: true })!
    ctx.drawImage(img, 0, 0)
    a = { w: c.width, h: c.height, data: ctx.getImageData(0, 0, c.width, c.height).data }
    atlasCache.set(img, a)
  }
  return a
}

const T = {
  sageLight: new Color('#a9bd96'),
  sage: new Color(palette.sage),
  moss: new Color('#5f7d63'),
  teal: new Color(palette.teal),
  salmon: new Color(palette.salmon),
  mustard: new Color(palette.mustard),
  wood: new Color('#c9a27a'),
  stone: new Color('#b9b1a5'),
  cream: new Color(palette.cream),
  blue: new Color(palette.blue),
  pink: new Color('#d98fb0'),
  white: new Color(palette.white),
}

const hsl = { h: 0, s: 0, l: 0 }
/** Maps an atlas colour (linear) onto the house palette. */
export function toHousePalette(src: Color, out: Color): Color {
  src.getHSL(hsl)
  const h = hsl.h * 360
  const { s, l } = hsl
  let t: Color
  if (l > 0.85) t = T.white
  else if (s < 0.18) t = l > 0.55 ? T.cream : T.stone
  else if (h < 15 || h >= 330) t = T.salmon
  else if (h < 48) t = l < 0.35 || s < 0.45 ? T.wood : T.salmon
  else if (h < 70) t = T.mustard
  else if (h < 100) t = T.sageLight
  else if (h < 150) t = l < 0.3 ? T.moss : T.sage
  else if (h < 200) t = T.teal
  else if (h < 260) t = T.blue
  else t = T.pink
  out.copy(t)
  // Keep part of the original shading (darker underside / lighter tips).
  out.getHSL(hsl)
  const tl = hsl.l
  out.setHSL(hsl.h, hsl.s, Math.min(0.95, Math.max(0.05, tl + (l - 0.45) * 0.35)))
  return out
}

/** Bakes palette vertex colours from the atlas under each UV. */
export function bakePaletteColors(g: BufferGeometry, map: Texture | null) {
  const uv = g.getAttribute('uv')
  const n = g.getAttribute('position').count
  const colors = new Float32Array(n * 3)
  const src = new Color()
  const out = new Color()
  const a = map && uv ? atlasPixels(map) : null
  // Quantized UVs come with a texture transform (KHR_texture_transform): apply it like the shader.
  map?.updateMatrix()
  const t = new Vector2()
  for (let i = 0; i < n; i++) {
    if (a && map) {
      t.set(uv.getX(i), uv.getY(i)).applyMatrix3(map.matrix)
      // glTF UVs: origin top-left (flipY = false).
      const u = ((t.x % 1) + 1) % 1
      const v = ((t.y % 1) + 1) % 1
      const px = Math.min(a.w - 1, Math.floor(u * a.w))
      const py = Math.min(a.h - 1, Math.floor(v * a.h))
      const k = (py * a.w + px) * 4
      src.setRGB(a.data[k] / 255, a.data[k + 1] / 255, a.data[k + 2] / 255).convertSRGBToLinear()
    } else src.set(palette.sage)
    toHousePalette(src, out)
    colors.set([out.r, out.g, out.b], i * 3)
  }
  g.setAttribute('color', new Float32BufferAttribute(colors, 3))
}
