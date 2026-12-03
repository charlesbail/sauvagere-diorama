import { Color, MathUtils, Vector3 } from 'three'
import { DEFAULT_WIND, sunPosition, type Conditions, type SceneMode, type WeatherType } from '../../config/environment'
import type { WoodUniforms } from '../woodMaterial'

/*
 * Turns Conditions (a moment + weather) into everything the scene reads each frame:
 * sun / moon light, hemisphere fill, backdrop gradient, fog, cloud cover, precipitation,
 * snow cap, wetness, grade offsets and lightning. Weather channels ease over ~2 s.
 * Plain object, no React: components read it in useFrame.
 */

/** Weather broken into channels that blend independently. */
interface Channels {
  overcast: number
  clouds: number // number of clouds (float, 0–5)
  cloudDark: number
  rain: number
  snow: number
  fog: number
  storm: number
  wind: number // 0–1
}

const ZERO: Channels = { overcast: 0, clouds: 0, cloudDark: 0, rain: 0, snow: 0, fog: 0, storm: 0, wind: 0.15 }

function channelsFor(type: WeatherType, i: number, windMs: number): Channels {
  const c: Channels = { ...ZERO, wind: MathUtils.clamp(windMs / 12, 0, 1) }
  switch (type) {
    case 'clear':
      c.clouds = i < 0.85 ? 1 : 0
      break
    case 'cloudy':
      c.overcast = 0.25 + 0.5 * i
      c.clouds = 2 + 3 * i
      c.cloudDark = 0.15 * i
      break
    case 'rain':
      c.overcast = 0.7 + 0.25 * i
      c.clouds = 4 + i
      c.cloudDark = 0.45 + 0.25 * i
      c.rain = 0.25 + 0.75 * i
      break
    case 'storm':
      c.overcast = 0.95
      c.clouds = 5
      c.cloudDark = 0.8
      c.rain = 0.7 + 0.3 * i
      c.storm = 0.5 + 0.5 * i
      break
    case 'snow':
      c.overcast = 0.55 + 0.3 * i
      c.clouds = 3 + 1.5 * i
      c.cloudDark = 0.12
      c.snow = 0.25 + 0.75 * i
      break
    case 'fog':
      c.overcast = 0.5
      c.clouds = 1
      c.fog = 0.4 + 0.6 * i
      break
  }
  return c
}

/** Sky keys by sun elevation (degrees). `back` is the studio backdrop tint, mixed by `mix`. */
interface Key {
  el: number
  sun: string
  sunI: number
  sky: string
  ground: string
  hemiI: number
  back: string
  mix: number
  night: number
}
const EVENING: Key[] = [
  { el: -18, sun: '#8ea2dc', sunI: 0.6, sky: '#3a4a86', ground: '#1a2036', hemiI: 1.0, back: '#2b3b70', mix: 1, night: 1 },
  { el: -8, sun: '#9a9ed6', sunI: 0.5, sky: '#525a92', ground: '#252840', hemiI: 1.0, back: '#3d4878', mix: 1, night: 0.9 },
  { el: -2, sun: '#ff9b78', sunI: 0.55, sky: '#a596bb', ground: '#4c3e47', hemiI: 0.95, back: '#b69eb3', mix: 0.9, night: 0.45 },
  { el: 2, sun: '#ffa268', sunI: 1.6, sky: '#f7c6a6', ground: '#8f7062', hemiI: 1.1, back: '#ecc9b2', mix: 0.55, night: 0 },
  { el: 8, sun: '#ffcb8c', sunI: 2.2, sky: '#fbe3c8', ground: '#b39b85', hemiI: 1.15, back: '#efdcc6', mix: 0.3, night: 0 },
  { el: 18, sun: '#fff4e6', sunI: 2.6, sky: '#fffaf2', ground: '#c9bdaf', hemiI: 1.2, back: '#ffffff', mix: 0, night: 0 },
]
// Dawn is pinker than dusk.
const MORNING: Key[] = EVENING.map((k) =>
  k.el === -2 ? { ...k, sun: '#ff9fa6', sky: '#b49cc4', back: '#c3a5bd' } : k.el === 2 ? { ...k, sun: '#ffab94', sky: '#f6c4c4', back: '#eec5c2' } : k,
)

const ca = new Color()
const cb = new Color()
function lerpColor(out: Color, a: string, b: string, t: number) {
  return out.set(a).lerp(cb.set(b), t)
}

/** Lowest elevation used for the light direction in daytime: keeps shadows on the set. */
const MIN_LIGHT_EL = 14

export class EnvController {
  readonly uniforms: WoodUniforms
  /** Seconds of animation (advances only while frames render). */
  time = 0
  reducedMotion = false
  mode: SceneMode = 'studio'

  private date = new Date()
  private target: Channels = { ...ZERO }
  private snowTarget = 0
  private snowForced: number | undefined
  readonly ch: Channels = { ...ZERO }
  snowAcc = 0
  wet = 0

  // Derived, read by components every frame.
  readonly sunDir = new Vector3(0, 1, 0)
  readonly sunColor = new Color()
  sunI = 0
  readonly hemiSky = new Color()
  readonly hemiGround = new Color()
  hemiI = 1
  readonly backTop = new Color()
  readonly backBottom = new Color()
  readonly fogColor = new Color()
  fogNear = 1800
  fogFar = 4200
  /** 0 day → 1 night (windows glow, interior light). */
  night = 0
  envI = 0.3
  shadowSoft = 0
  readonly grade = { temperature: 0, saturation: 0, contrast: 0, brightness: 0 }
  flash = 0
  private nextFlash = 3
  private lookBack = new Color('#E4DED6')

  constructor(uniforms: WoodUniforms) {
    this.uniforms = uniforms
  }

  set(c: Conditions, lookBackground: string, mode: SceneMode, reducedMotion: boolean) {
    this.date = c.date
    const w = c.weather
    this.target = channelsFor(w.type, MathUtils.clamp(w.intensity, 0, 1), w.wind ?? DEFAULT_WIND[w.type])
    this.snowTarget = w.type === 'snow' ? Math.min(1, 0.45 + 0.6 * w.intensity) : 0
    this.snowForced = w.snowAccumulation
    this.lookBack.set(lookBackground)
    this.mode = mode
    this.reducedMotion = reducedMotion
  }

  /** True while something keeps moving (needs an ambient frame loop). */
  get animated() {
    return (
      this.ch.clouds > 0.05 ||
      this.ch.rain > 0.01 ||
      this.ch.snow > 0.01 ||
      this.mode === 'diorama' ||
      // Snow cap still building up or melting: slow, the ambient rate is enough.
      Math.abs((this.snowForced ?? this.snowTarget) - this.snowAcc) > 0.005
    )
  }

  /** Advances blends; returns true while a transition is running (render every frame). */
  update(dt: number): boolean {
    dt = Math.min(dt, 0.1)
    this.time += dt
    let busy = false
    const k = 1 - Math.exp(-dt * 2.2) // ~2 s to settle
    for (const key of Object.keys(this.ch) as (keyof Channels)[]) {
      const d = this.target[key] - this.ch[key]
      // Settle tolerance: small enough to be invisible, large enough to end the full-rate blend.
      if (Math.abs(d) > 0.01) {
        this.ch[key] += d * k
        busy = true
      } else this.ch[key] = this.target[key]
    }
    // Snow builds up over ~6 s and melts over ~10 s; wetness follows the rain.
    const sTarget = this.snowForced ?? this.snowTarget
    const sd = sTarget - this.snowAcc
    if (Math.abs(sd) > 0.005) {
      this.snowAcc += sd * (1 - Math.exp(-dt * (this.snowForced !== undefined ? 3 : sd > 0 ? 0.35 : 0.9)))
      if (this.snowForced !== undefined) busy = true // a forced value (debug) should land quickly
    } else this.snowAcc = sTarget
    this.wet = this.ch.rain > 0 ? Math.min(1, this.ch.rain * 1.4) : 0
    this.uniforms.uSnow.value = this.snowAcc
    this.uniforms.uWet.value = this.wet

    this.updateSky()
    if (this.updateLightning(dt)) busy = true
    return busy
  }

  private updateSky() {
    const { elevation, azimuth } = sunPosition(this.date)
    const morning = azimuth < 180
    const keys = morning ? MORNING : EVENING
    let i = 0
    while (i < keys.length - 2 && elevation > keys[i + 1].el) i++
    const a = keys[i]
    const b = keys[i + 1]
    const t = MathUtils.smoothstep(elevation, a.el, b.el)
    const c = this.ch

    // Sun above the horizon, moon (opposite, fixed height) below.
    const night = MathUtils.lerp(a.night, b.night, t)
    this.night = night
    const day = elevation > -4
    const el = day ? Math.max(elevation, MIN_LIGHT_EL) : 38
    const az = day ? azimuth : (azimuth + 180) % 360
    const er = MathUtils.degToRad(el)
    const ar = MathUtils.degToRad(az)
    // Scene axes: +x east, +z south, +y up.
    this.sunDir.set(Math.cos(er) * Math.sin(ar), Math.sin(er), -Math.cos(er) * Math.cos(ar)).normalize()

    lerpColor(this.sunColor, a.sun, b.sun, t)
    this.sunI = MathUtils.lerp(a.sunI, b.sunI, t) * (1 - 0.78 * c.overcast) * (1 - 0.35 * c.storm)
    lerpColor(this.hemiSky, a.sky, b.sky, t)
    lerpColor(this.hemiGround, a.ground, b.ground, t)
    this.hemiI = MathUtils.lerp(a.hemiI, b.hemiI, t) * (1 + 0.18 * c.overcast) * (1 - 0.25 * c.storm)
    this.shadowSoft = c.overcast

    // Backdrop: the look's colour by day, tinted towards the sky key at other times.
    const mix = MathUtils.lerp(a.mix, b.mix, t)
    ca.set(a.back).lerp(cb.set(b.back), t)
    const back = this.backBottom.copy(this.lookBack).lerp(ca, mix)
    // Overcast: desaturate and cool, keeping the brightness.
    if (c.overcast > 0) {
      const l = luminance(back)
      ca.setRGB(l * 0.95, l * 0.99, l * 1.07)
      back.lerp(ca, 0.65 * c.overcast)
    }
    if (c.storm > 0) back.multiplyScalar(1 - 0.28 * c.storm)
    if (c.snow > 0) back.lerp(ca.setRGB(0.86, 0.89, 0.94).multiplyScalar(0.25 + 0.75 * (1 - night)), 0.35 * c.snow)
    if (c.fog > 0) {
      const l = luminance(back)
      back.lerp(ca.setRGB(l * 1.02 + 0.06, l * 1.03 + 0.06, l * 1.05 + 0.06), 0.6 * c.fog)
    }
    if (this.flash > 0) back.lerp(ca.set('#dfe6ff'), this.flash * 0.6)
    this.fogColor.copy(back)
    // Gradient: a little lighter at the top in the studio, a real sky in the diorama.
    if (this.mode === 'diorama') {
      this.backTop.copy(back).lerp(this.hemiSky, 0.25).multiplyScalar(1.04)
      this.backBottom.multiplyScalar(0.93)
    } else {
      this.backTop.copy(back).multiplyScalar(1.03)
    }

    // Fog: a far studio fade; the fog weather pulls it in around the house.
    this.fogNear = MathUtils.lerp(1800, 380, c.fog)
    this.fogFar = MathUtils.lerp(4200, 1750, c.fog)

    this.envI = 0.3 * (1 - 0.7 * night) * (1 + 0.3 * c.overcast)
    this.hemiI += this.flash * 2.5

    // Grade offsets (added to the look's grade).
    const golden = day ? Math.max(0, 1 - Math.abs(elevation - 4) / 8) : 0
    this.grade.temperature = 0.15 * golden - 0.25 * night - 0.25 * c.overcast - 0.1 * c.snow
    this.grade.saturation = -0.25 * c.overcast - 0.25 * c.fog + 0.05 * golden - 0.15 * night
    this.grade.contrast = -0.12 * c.fog - 0.05 * c.overcast
    this.grade.brightness = 0.05 * c.snow
  }

  private updateLightning(dt: number): boolean {
    if (this.ch.storm < 0.3 || this.reducedMotion) {
      this.flash = 0
      return false
    }
    this.nextFlash -= dt
    if (this.nextFlash <= 0) {
      this.flashAge = 0
      this.nextFlash = 4 + Math.random() * 7 * (1.3 - this.ch.storm)
    }
    // Double flash over ~0.3 s.
    const t = (this.flashAge += dt)
    const f = t < 0.08 ? 1 - t / 0.08 : t > 0.14 && t < 0.3 ? (1 - (t - 0.14) / 0.16) * 0.7 : 0
    this.flash = f * this.ch.storm
    return this.flash > 0
  }
  private flashAge = 10
}

function luminance(c: Color) {
  return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b
}
