# src/house — La Sauvagère 3D module

The only folder that moves into the PWA. It never imports from `src/demo`, and imports its own
files by relative path, so it can live anywhere (e.g. `components/house/`).

```tsx
import { HouseScene, type HouseHandle } from '@/components/house'

const house = useRef<HouseHandle>(null)
<HouseScene ref={house} look="plans" roofOpen={open} className="h-[60dvh] w-full" />
house.current?.setCameraShot('back-three-quarter')
```

- `index.ts` and `HouseScene.tsx` contain no three.js code. The 3D chunk (three + R3F + scene)
  loads with `next/dynamic` (server rendering off) when the component mounts. `assets/poster.jpg`
  is shown until the first frame.
- Peer dependencies: `three`, `@react-three/fiber`, `@react-three/drei` (versions in the sandbox's
  `package.json`), Next.js 15 and React 19.
- No network requests and no CDN assets. Do not use drei helpers that fetch from a CDN
  (`Environment` presets, `Text` default fonts).
- Every dimension lives in `config/houseConfig.ts`; looks/palette in `config/looks.ts`.
- `?debug` (or the `debug` prop) exposes `window.__house` for tests: frame counter, shots,
  orthographic elevations.
