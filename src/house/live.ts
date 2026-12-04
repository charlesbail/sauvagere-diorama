'use client'

import { useEffect, useMemo, useState } from 'react'
import { OPEN_METEO_URL, weatherFromOpenMeteo, type Conditions, type OpenMeteoCurrent, type Weather } from './config/environment'

/*
 * Live conditions for Vaugneray (PRD §6.4). Open-Meteo is the only network call of the module.
 * - Refreshes every 20 min, only while the page is visible.
 * - Keeps the last response in localStorage, so the scene works offline.
 * - Falls back to clear weather (and the computed sun) when there is no data.
 */

const CACHE_KEY = 'sauvagere.weather.v2' // v2: adds temperature and code
const REFRESH_MS = 20 * 60 * 1000
const CLEAR: Weather = { type: 'clear', intensity: 1 }

interface Cached {
  at: number
  weather: Weather
}

function readCache(): Cached | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY)
    return raw ? (JSON.parse(raw) as Cached) : null
  } catch {
    return null
  }
}

/** Fetches the current weather in Vaugneray. Throws on network or HTTP errors. */
export async function fetchLiveWeather(signal?: AbortSignal): Promise<Weather> {
  const res = await fetch(OPEN_METEO_URL, { signal })
  if (!res.ok) throw new Error(`Open-Meteo HTTP ${res.status}`)
  const json = (await res.json()) as { current?: OpenMeteoCurrent }
  if (!json.current) throw new Error('Open-Meteo: no current data')
  return weatherFromOpenMeteo(json.current)
}

/**
 * Current moment (ticks every minute) and weather (live, cached or fallback).
 * With `weather: false` nothing is fetched and the weather stays clear.
 */
export function useLiveConditions({ weather: fetchWeather = true }: { weather?: boolean } = {}): Conditions {
  const [date, setDate] = useState(() => new Date())
  const [w, setW] = useState<{ weather: Weather; source: Conditions['source']; updatedAt?: number }>({ weather: CLEAR, source: 'fallback' })

  useEffect(() => {
    const id = setInterval(() => setDate(new Date()), 60 * 1000)
    return () => clearInterval(id)
  }, [])

  useEffect(() => {
    if (!fetchWeather) return
    let timer: ReturnType<typeof setTimeout> | undefined
    let ctrl: AbortController | undefined
    const cached = readCache()
    if (cached) setW({ weather: cached.weather, source: 'cache', updatedAt: cached.at })

    const load = async () => {
      clearTimeout(timer)
      if (document.visibilityState !== 'visible') return // resumes on visibilitychange
      const last = readCache()
      const age = last ? Date.now() - last.at : Infinity
      if (age < REFRESH_MS) {
        timer = setTimeout(load, REFRESH_MS - age)
        return
      }
      ctrl?.abort()
      ctrl = new AbortController()
      try {
        const weather = await fetchLiveWeather(ctrl.signal)
        const at = Date.now()
        try {
          localStorage.setItem(CACHE_KEY, JSON.stringify({ at, weather } satisfies Cached))
        } catch {
          /* storage full or blocked: keep going without a cache */
        }
        setW({ weather, source: 'live', updatedAt: at })
      } catch (e) {
        if ((e as Error).name === 'AbortError') return
        // Offline or blocked: keep what we have (cache or clear) and retry later.
      }
      timer = setTimeout(load, REFRESH_MS)
    }

    load()
    document.addEventListener('visibilitychange', load)
    return () => {
      clearTimeout(timer)
      ctrl?.abort()
      document.removeEventListener('visibilitychange', load)
    }
  }, [fetchWeather])

  return useMemo(() => ({ date, ...w }), [date, w])
}
