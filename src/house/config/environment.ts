/**
 * Time, weather and place (PRD §6). Plain data and maths: no three.js, safe in the light shell.
 */

export type WeatherType = 'clear' | 'cloudy' | 'rain' | 'snow' | 'fog' | 'storm'

export interface Weather {
  type: WeatherType
  /** 0–1. */
  intensity: number
  /** Wind speed in m/s (drives cloud drift, rain slant and grass sway). Defaults per type. */
  wind?: number
  /** Forces the snow cap (0–1) instead of letting it build up while it snows. */
  snowAccumulation?: number
  /** Live data only: air temperature in °C, for the app's weather label. The scene ignores it. */
  temperature?: number
  /** Live data only: the WMO weather code it was mapped from, for the app's weather icon. */
  code?: number
}

/** What the scene shows: a moment and the weather. */
export interface Conditions {
  date: Date
  weather: Weather
  /** Where the values come from. */
  source: 'live' | 'cache' | 'manual' | 'fallback'
  /** When the weather was fetched (live / cache). */
  updatedAt?: number
}

/** Vaugneray (69670), France. */
export const PLACE = { name: 'Vaugneray', lat: 45.738, lon: 4.656, timeZone: 'Europe/Paris' } as const

export const DEFAULT_WIND: Record<WeatherType, number> = { clear: 2, cloudy: 3.5, rain: 4.5, snow: 2.5, fog: 0.8, storm: 10 }

/* ---------- Local time at the house (not the viewer's timezone) ---------- */

const fmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: PLACE.timeZone,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

function wall(date: Date) {
  const p: Record<string, number> = {}
  for (const x of fmt.formatToParts(date)) if (x.type !== 'literal') p[x.type] = Number(x.value)
  return p as { year: number; month: number; day: number; hour: number; minute: number }
}

/** Hours (0–24) on the clock in Vaugneray at `date`. */
export function localHours(date: Date): number {
  const w = wall(date)
  return w.hour + w.minute / 60
}

/** The moment it is `hours` o'clock in Vaugneray, on the same local day as `day`. */
export function dateAtLocalHours(hours: number, day: Date = new Date()): Date {
  const w = wall(day)
  const h = ((hours % 24) + 24) % 24
  const guess = Date.UTC(w.year, w.month - 1, w.day, Math.floor(h), Math.round((h % 1) * 60))
  const g = wall(new Date(guess))
  const offset = Date.UTC(g.year, g.month - 1, g.day, g.hour, g.minute) - guess
  return new Date(guess - offset)
}

/* ---------- Sun ---------- */

const RAD = Math.PI / 180

/**
 * Sun position (low-precision astronomical almanac, good to ~0.1°).
 * Returns elevation and azimuth in degrees; azimuth from north, clockwise (east = 90).
 */
export function sunPosition(date: Date, lat: number = PLACE.lat, lon: number = PLACE.lon) {
  const d = date.getTime() / 86400000 - 10957.5 // days since J2000.0
  const g = (357.529 + 0.98560028 * d) * RAD
  const q = 280.459 + 0.98564736 * d
  const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD
  const e = (23.439 - 0.00000036 * d) * RAD
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L))
  const dec = Math.asin(Math.sin(e) * Math.sin(L))
  const gmst = (((18.697374558 + 24.06570982441908 * d) % 24) + 24) % 24
  const ha = (gmst * 15 + lon) * RAD - ra
  const la = lat * RAD
  const el = Math.asin(Math.sin(la) * Math.sin(dec) + Math.cos(la) * Math.cos(dec) * Math.cos(ha))
  const az = Math.atan2(-Math.sin(ha), Math.cos(la) * Math.tan(dec) - Math.sin(la) * Math.cos(ha))
  return { elevation: el / RAD, azimuth: ((az / RAD) + 360) % 360 }
}

/* ---------- Open-Meteo ---------- */

export const OPEN_METEO_URL =
  `https://api.open-meteo.com/v1/forecast?latitude=${PLACE.lat}&longitude=${PLACE.lon}` +
  '&current=temperature_2m,weather_code,cloud_cover,precipitation,rain,snowfall,wind_speed_10m,is_day&daily=sunrise,sunset&timezone=Europe%2FParis'

export interface OpenMeteoCurrent {
  weather_code: number
  temperature_2m?: number
  cloud_cover?: number
  precipitation?: number
  wind_speed_10m?: number
}

/** WMO weather code (Open-Meteo `current`) → scene weather. */
export function weatherFromOpenMeteo(c: OpenMeteoCurrent): Weather {
  const code = c.weather_code
  const wind = c.wind_speed_10m !== undefined ? c.wind_speed_10m / 3.6 : undefined // km/h → m/s
  const cover = (c.cloud_cover ?? 50) / 100
  const pick = (type: WeatherType, intensity: number): Weather => {
    // Measured precipitation can only make it stronger.
    const p = c.precipitation ?? 0
    const i = type === 'rain' || type === 'snow' || type === 'storm' ? Math.max(intensity, Math.min(p / 4, 1)) : intensity
    return { type, intensity: i, wind, temperature: c.temperature_2m, code }
  }
  if (code === 0 || code === 1) return pick('clear', code === 0 ? 1 : 0.7)
  if (code === 2 || code === 3) return pick('cloudy', Math.max(code === 2 ? 0.5 : 0.85, cover))
  if (code === 45 || code === 48) return pick('fog', 0.75)
  if (code >= 51 && code <= 57) return pick('rain', code >= 55 ? 0.4 : 0.25)
  if (code === 61 || code === 80) return pick('rain', 0.4)
  if (code === 63 || code === 81 || code === 66) return pick('rain', 0.65)
  if (code === 65 || code === 82 || code === 67) return pick('rain', 0.9)
  if (code === 71 || code === 77 || code === 85) return pick('snow', 0.4)
  if (code === 73) return pick('snow', 0.65)
  if (code === 75 || code === 86) return pick('snow', 0.9)
  if (code === 95) return pick('storm', 0.7)
  if (code === 96 || code === 99) return pick('storm', 1)
  return pick('cloudy', cover)
}
