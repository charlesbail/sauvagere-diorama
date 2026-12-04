# src/house — La Sauvagère 3D module

The only folder that moves into the PWA. It never imports from `src/demo`, and imports its own
files by relative path, so it can live anywhere (e.g. `components/house/`).

```tsx
import { HouseScene, type HouseHandle } from '@/components/house'

const house = useRef<HouseHandle>(null)
<HouseScene ref={house} look="plans" roofOpen={open} className="h-[60dvh] w-full" />
house.current?.setCameraShot('back-three-quarter')

// Time and weather: omit both for live Vaugneray (clock + Open-Meteo), or set them.
<HouseScene time={21.5} weather={{ type: 'rain', intensity: 0.7, wind: 5 }} />

// Paper ticket out of the back slot (PRD §7): the camera closes in while it prints, then goes
// back; the ticket stays hanging until the next one. Resolves once the camera is back.
await house.current?.printMessage('Bonjour Mamie !')
house.current?.setPrintPaused(true)
house.current?.clearTicket()
<HouseScene paper={{ feedSpeed: 30, stepped: false }} /> // defaults for every print
```

- `index.ts` and `HouseScene.tsx` contain no three.js code. The 3D chunk (three + R3F + scene)
  loads with `next/dynamic` (server rendering off) when the component mounts. `assets/poster.jpg`
  is shown until the first frame.
- Peer dependencies: `three`, `@react-three/fiber`, `@react-three/drei`, `postprocessing`
  (versions in the sandbox's `package.json`), Next.js 15 and React 19.
- One network request: Open-Meteo (`live.ts`), only when `weather` is omitted and `live` is not
  false. Runs in the light shell, refreshes every 20 min while the page is visible, caches the
  last response in localStorage (`sauvagere.weather.v2`) and falls back to clear weather.
  Live weather also carries `temperature` (°C) and the WMO `code`, so the app can show its
  "5°C" label and icon from the same request instead of calling Open-Meteo itself.
  `useLiveConditions()` and `fetchLiveWeather()` are exported if the app wants the data itself.
- Time is the clock in Vaugneray (Europe/Paris), whatever the viewer's timezone. The sun position
  is computed for Vaugneray's latitude/longitude; colours follow the sun's elevation.
- No CDN assets. Do not use drei helpers that fetch from a CDN (`Environment` presets, `Text`
  default fonts).
- Every dimension lives in `config/houseConfig.ts`; looks/palette in `config/looks.ts`;
  place, sun maths and the weather-code mapping in `config/environment.ts`.
- Ambient motion (clouds, rain, snow) renders at a capped rate (24/30/60 fps by tier); a clear
  scene renders nothing while idle.
- Island props: the 3dgarden models in `assets/scenery-props.glb`, placed by `config/scenery.ts`
  (house palette, painted wood). The GLB (~90 KB) loads after the first frame. `scenery={{ props: false }}`
  hides them.
- Prints queue: calls made before the 3D chunk is ready, or while a ticket is printing, play in
  order. The ticket text is drawn on a canvas with the system monospace font (no font download);
  it reads upright from behind the house. Parameters and defaults: `config/paper.ts`
  (`DEFAULT_PAPER`). With reduced motion the feed runs 4x faster and the hum shake is off.
- `?debug` (or the `debug` prop) exposes `window.__house` for tests: frame counter, shots,
  orthographic elevations, paper state.
