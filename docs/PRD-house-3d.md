# PRD — "La Sauvagère" 3D house view

**Project:** Maison tangible / La Sauvagère, a connected wooden house
**Feature:** An interactive Three.js view of the physical house inside the existing PWA
**Status:** M1–M4 done in the sandbox. Integration into the app (M5–M10) planned on 2026-12-04, with the app's UI revamp.

---

## 1. Context

We are building a small physical wooden house. Inside it, a thermal printer driven by an ESP32 (over Wi-Fi) prints messages sent from our progressive web app (PWA). The hardware and the app already work.

This feature adds a 3D view of the house to the app. The view should:
- feel like the real object: wood, paint and proportions from the designer's plans,
- show the "state of the world": weather and day/night,
- tie the app to the object: when a message is sent, a paper ticket comes out of the house in 3D.

Reference material lives in `docs/references/` (see §11). **Read the plans PDF and look at every reference image before writing code.**

## 2. Goals

1. A 3D model of the house, built in code from the plan dimensions, that people can rotate.
2. A crafted, tactile render: a wooden object photographed in a studio, with miniature depth of field.
3. Weather (clear / cloudy / rain / snow / fog) and a continuous day/night cycle.
4. A **paper-ticket animation** that plays when a message is printed.
5. A **debug GUI** to tweak every visual parameter and trigger animations, with presets that can be saved.
6. A clean API, so the PWA can drive the scene (`setWeather`, `setTime`, `printMessage`…).
7. Smooth on mid-range phones, since this is a PWA.

### Non-goals (v1)
- Photorealism. We want "handmade object", not "architectural render".
- Real-time sync with the physical printer (keep a hook for it, see §8.4).
- A user-facing editor. The GUI is for the team only.

## 3. Art direction

### 3.1 What the references say
| Theme | Seen in | What it means for the render |
|---|---|---|
| **Archetypal house block**: a pentagon silhouette with solid, simple volumes | almost every reference | Simple, readable geometry. Slightly softened edges (≈0.5–1 mm bevel), never sharp CG edges. |
| **Natural light wood** (ash, pine, plywood) with visible vertical grain; plywood edge layers | wooden houses, madlab, green-roof plywood house | Main material = light wood with grain running vertically on walls. Plywood edge lines where panels meet. |
| **Colour as a "cap" or a "dip"**: painted roof only, or a two-tone split | madlab, üsta diffusers, colour-roof blocks | Paint is **matte**, slightly brushed, with wood grain showing through faintly. Colour is concentrated on roofs, windows and the base. |
| **Muted palette**: teal blue, terracotta/rust, mustard, sage green, slate/navy, off-white | all colour references | See palette §3.3. No saturated primaries. |
| **Studio product photography**: soft white/grey backdrop, big soft light, gentle contact shadows | most product shots | Default scene = the object on a table / seamless backdrop, not a full landscape. |
| **Little props**: lollipop trees, cone trees, a wooden base | Etsy houses with trees | Environment elements (trees, clouds, grass) are **wooden or clay-like miniatures**, not realistic. Clouds = soft puffy "felt/clay" blobs. |
| **Print and stamp textures**: risograph grain, block-print silhouettes, paper | stamps, linocut houses, teal illustration | A subtle **paper grain** overlay in post. The paper ticket and 2D UI use this print language. |
| **Tiny Glade** (game screenshots) | the 3 screenshots | Soft ambient occlusion, warm light, **tilt-shift depth of field**, a cosy night look with glowing windows. |
| **Removable roof** | madlab, plans p.5 | Roof is a separate object that can lift off (maintenance view, debug). |
| **Small-scale scenery** (added at M3): low-poly island, bell-jar dioramas, toon lighthouse, Tolan app | `art-direction/*` | Simple colours and mood, a few simple props, a small world around the house. Props are low-poly painted-wood miniatures (cone and lollipop trees, rocks, stepping stones, flowers, short grass tufts) on a plywood island; no realism. |

### 3.2 Look presets (switchable in the debug GUI)
1. **`plans`** (DEFAULT, the real finish): **the cream walls are bare, unpainted wood** (light plywood or ash, visible grain, clear matte varnish). **Everything else is the same wood, painted** matte in the PDF colours: roof, tower, pyramid, chimneys, base plate and every opening. Where paint is thin, wood grain should show through faintly. The `cream` hex is the target average tone of the bare wood.
2. **`natural`**: raw light wood body, painted roof and openings only (like the madlab and green-roof references).
3. **`plaster`**: matte white body, coloured roof (like the white paper and plaster references).
4. **`illustration`** (stretch goal): flat-ish shading, hard long shadows, strong paper grain, teal background (like the teal three-houses illustration).

Each preset is just a JSON of material and palette values. Presets must be easy to add.

### 3.3 Palette (starting values; tune in the GUI)
```
navy     #2E2F45   roof, cone, some windows/doors
salmon   #F4A88A   base plate, chimney, some windows
blue     #4A9BE8   chimney, windows, doors (refs suggest muting to ~#3F7FB8)
cream    #F2E6D6   main walls (plans preset)
white    #FAFAF7   tower, some windows
wood     #E3CBA8   raw wood base tone (grain: #C9A97F)
teal     #4E8A92   alternative background / illustration preset
mustard  #E7B33E   accent (alt roof)
sage     #7E9A7A   accent (trees, alt roof)
```

## 4. The model (from the plans PDF)

Units: **1 scene unit = 1 mm**. Put the origin at the centre of the base plate, on its top face.

### 4.1 Volumes
| Part | Dimensions (mm) | Notes |
|---|---|---|
| Base plate | 310 × 170 × 20 thick | 20 mm margin around house + tower. Painted salmon. |
| Main body | 220 (W) × 130 (D) × 130 (H) | **Bare wood.** Hollow (printer + ESP32 inside). |
| Roof | **hip roof**: eaves = full 220 × 130 footprint, no overhang; **height 50**; ridge 50 long, centred, along the width | Painted navy. **Separate object**, can lift off. |
| Chimney left | 25 × 25 section, x = 37→62 mm from the body's left edge (front view); top at 195 mm above the base-plate top | Painted salmon. Comes out through the front roof slope. |
| Chimney right | 25 × 25, x = 158→183 mm; top at 195 mm | Painted blue. |
| Tower | 50 × 50 footprint × 160 H, touching the right side of the body (front view) | Painted white. |
| Tower top | **square pyramid**, 60 H (apex at 220 mm) | Painted navy. |
| Ticket slot | back facade, **70 W × 10 H**, centred horizontally (x = 75→145 mm), bottom at 66 mm / top at 76 mm above the base-plate top | Navy. **This is where the paper comes out** (58 mm paper fits). |

All values were measured from the PDF drawings (scale ≈ 3.77 px/mm, checked against the dimensioned 220, 130, 160 and 60 mm). Chimney depth isn't drawn, so it's assumed square; put the chimneys at mid-depth of the front slope. Keep **everything in one `houseConfig` object**.

### 4.2 Openings (applied painted pieces, data-driven)
The side views show the openings in profile sticking out ~5 mm, so model them as **applied painted wooden pieces, ~5 mm thick**. Measured layout (x = centre from the body's left edge as seen from that facade; y from the base-plate top):
- Three columns at **x = 49, 110, 171 mm**.
- Ovals (horizontal): 27.5 W × 18 H, centred at y = 104.
- Square windows: 25 × 25, y = 58.5→83.5.
- Doors: 25 W × 42 H, from y = 0. The arched door has a semicircular top (r = 12.5).
- Tower oval (vertical): 18 W × 27.5 H, centred at y = 104.

Facade by facade:

- **Front (south)**: top row = 3 ovals (salmon, blue, salmon); middle row = squares (blue, white, navy); bottom row = doors (navy rectangle, salmon arched, blue rectangle). Tower: 1 blue oval.
- **Back (north)**: top row = ovals (salmon, blue, white); the **slot**; bottom row = doors (navy, salmon arched, blue). The tower is on the left when seen from the back.
- **Left / right**: see plans p.6. An oval up top, two rows of squares, small coloured "shutter" strips on the edges.

Exact positions are not critical for v1. Make the config easy to edit, and expose position nudges in the GUI if cheap.

### 4.3 Construction details that sell "real object"
- A small bevel on every edge (RoundedBoxGeometry or a custom bevel).
- Plywood edge layering visible on the roof edges and base plate edges (striped texture on the edge faces).
- Slight imperfections: paint not perfectly even, tiny colour variation between panels.

## 5. Rendering

### 5.1 Stack
- **three.js** (latest r17x), WebGL2. *If the PWA uses React, use @react-three/fiber + drei + @react-three/postprocessing. Otherwise use plain three.js.* (Check the repo and pick one.)
- **postprocessing** (pmndrs) for effects.
- **lil-gui** (or Tweakpane) for the debug GUI.
- No heavy assets. Wood and paint textures are **procedural shaders** or small CC0 textures (e.g. ambientCG), ≤ 1 MB total.

### 5.2 Lighting and materials
- `MeshStandardMaterial` / `MeshPhysicalMaterial`, all matte (roughness 0.7–0.9).
- Tone mapping: AgX or ACES. Colours must still match the palette.
- Key light = a directional "sun" with soft shadows (PCFSoft or VSM, tight shadow camera around the model). Fill = a hemisphere light or a small environment map.
- Contact shadow under the base plate (baked or `ContactShadows`).

### 5.3 Post-processing chain
1. Ambient occlusion (N8AO or SAO). This is the biggest contributor to the "object" feel.
2. **Tilt-shift / bokeh depth of field**, focused on the house, with configurable focus distance, range and blur.
3. Bloom (low, mostly for the night windows).
4. Colour grade (temperature, saturation, vignette).
5. **Paper grain** overlay (subtle, animated or static).
6. SMAA / FXAA.

### 5.4 Camera and controls
- Perspective camera with a narrow FOV (≈20–30°) for a near-isometric miniature feel.
- OrbitControls: rotation on Y, polar angle clamped (no views from below the table), clamped zoom, damping, no pan by default.
- Optional idle auto-rotate (slow), stops on interaction.
- Camera "shots" (front, back, ¾, top), with smooth transitions callable from the API (used by the paper animation).

### 5.5 Quality tiers
`low / medium / high`, auto-picked from device and GPU, overridable in the GUI:
- low: no AO, no DOF (or a cheap blur), DPR ≤ 1.5, 1024 shadow map
- medium: AO at half resolution, DOF, DPR ≤ 2
- high: everything, 2048 shadows

## 6. Environment

### 6.1 Scene
- One scene, the **diorama**: a small sandy island in a lagoon around the base, under a sky gradient driven by the time of day.
- Props (trees, pines, bushes, grass, flowers, rocks, a stump) are **3dgarden** low-poly models (free library), merged into one meshopt GLB (`src/house/assets/scenery-props.glb`), recoloured to the house palette and drawn with the painted-wood material, one instanced mesh per model. Their placement lives in `src/house/config/scenery.ts`, written by the sandbox's layout editor.
- The studio mode (seamless backdrop) and the procedural cone / lollipop props were removed (Dec 2026).

### 6.2 Day / night
- `time` in hours, 0–24. Drives the sun position (arc), light colour and intensity, sky/backdrop gradient, and fog colour.
- Key moments: dawn (pink/peach), day (neutral warm), golden hour (amber), night (deep blue, like the Tiny Glade night screenshot).
- At night: the windows glow warm (emissive and bloom), an optional warm point light inside the house, and a soft lamp glow on the base.
- The API accepts a real time (and optional lat/long for sunrise and sunset) or a manual value.

### 6.3 Weather
`clear | cloudy | rain | snow | fog | storm`, plus an `intensity` value from 0 to 1. Transitions blend over ~2 s.
- **Clouds**: 1–5 puffy clay/felt-like blobs (merged spheres, soft shading) drifting slowly above the house. They darken for rain.
- **Rain**: short streak particles (GPU points or instanced lines) and small splashes on the base. Slightly darker, cooler grade.
- **Snow**: slow flakes, plus a progressive white "snow cap" on the roof and base (shader blend driven by `snowAccumulation`).
- **Fog**: depth fog plus a lower-contrast grade.
- **Sun**: clear sky, crisper shadows, warmer grade.
- The API takes a simple weather object, so the PWA can map any weather service onto it.

### 6.4 Live data: Vaugneray, France
- Location: **Vaugneray (69670), France**, about **45.738 N, 4.656 E**, timezone Europe/Paris.
- Weather source: **Open-Meteo** (free, no API key, CORS-enabled): `https://api.open-meteo.com/v1/forecast?latitude=45.738&longitude=4.656&current=weather_code,cloud_cover,precipitation,rain,snowfall,wind_speed_10m,is_day&daily=sunrise,sunset&timezone=Europe%2FParis`
- Map the WMO `weather_code` to `clear | cloudy | fog | rain | snow | storm`, with intensity from precipitation / cloud cover. Wind drives the cloud drift and the grass sway.
- Day/night uses **Vaugneray's local time** plus Open-Meteo's sunrise and sunset (not the viewer's timezone).
- The same request also returns `temperature_2m`: the scene ignores it, but the app shows it with its weather icon, so the app no longer calls Open-Meteo itself (decided 2026-12-04).
- PWA: this is the **only** allowed network call. Refresh every 15–30 min and only when the app is visible. Cache the last response in localStorage, so the scene works offline with the last known weather. Fall back to `clear` and the computed sun if there is no data.
- The debug GUI can override live data (a "live / manual" toggle).

## 7. Paper-ticket animation (key feature)

The paper comes out of the **slot on the back facade**, which ties the app message to the physical printer.

### 7.1 Sequence
1. **Pre-roll** (optional): the camera eases to a close-up on the slot, from behind (decision 2026-12-03, replaces the back ¾ shot). A tiny "printer hum" shake of the house (amplitude in the GUI).
2. **Feed**: a strip of thermal paper (default width 58 mm, matching standard thermal printers) pushes out of the slot at `feedSpeed`, in steps or smoothly (the `stepped` option imitates a thermal printer's line-by-line motion).
3. **Print reveal**: the message text appears on the paper as it comes out (a canvas texture updated line by line). Monospace / receipt font, slight ink unevenness.
4. **Curl / droop**: the strip bends under gravity as it gets longer (bone or vertex-shader bend; `curl` and `stiffness` params).
5. **End**: the ticket always stays hanging from the slot; it never falls to the ground (decision 2026-12-03: `tear` and `flyAway` dropped).
6. **Return**: the camera eases back to the previous shot. The ticket can remain visible until the next one.

### 7.2 Parameters (all in the GUI)
`message`, `paperWidth`, `paperLength` (auto from text or fixed), `feedSpeed`, `stepped`, `stepInterval`, `curl`, `stiffness`, `cameraFollow` (bool), `shakeAmount`, `paperColor`, `inkColor`, `fontSize`, `grain`.
GUI buttons: **Play**, **Pause**, **Reset**, **Random message**.

### 7.3 API
`scene.printMessage(text, options?) => Promise<void>` resolves when the animation ends. It can be called by the app when a message is sent, or later when the ESP32 confirms the print (§8.4).

## 8. Integration with the PWA

### 8.1 Public API (framework-agnostic core)
```ts
const house = createHouseScene(containerEl, {
  look: 'plans' | 'natural' | 'plaster' | 'illustration',
  quality: 'auto' | 'low' | 'medium' | 'high',
  debug: boolean,           // also enabled by ?debug in the URL
});
house.setTime(hours | Date);
house.setWeather({ type, intensity });
house.setLook(name);
house.printMessage(text, opts);
house.liftRoof(open: boolean);
house.setCameraShot('front' | 'back' | 'three-quarter' | 'top');
house.dispose();
```
If the app is React, wrap it in a `<HouseScene />` component with props mapped to this API.

### 8.2 PWA behaviour
- Lazy-load three.js and the scene chunk (dynamic import). Show a static poster image until it is ready.
- Pause rendering when the tab is hidden or the canvas is off-screen (IntersectionObserver). Render on demand when idle if possible.
- Respect `prefers-reduced-motion` (no auto-rotate, shorter animations).
- Cap DPR. Handle resize and WebGL context loss.
- Bundle budget for the scene chunk: aim for ≤ 250 KB gzipped, excluding three.js.

### 8.3 Debug GUI
- Lives in the sandbox only (the app's dev-only `/sandbox` route from M6), never in the production app.
- Hidden by default. Enabled with `?debug` or a `debug` option.
- Folders: **Look/Palette** (every colour), **Materials** (roughness, grain scale, paint opacity, bevel), **Camera** (FOV, shots, auto-rotate), **Time** (slider + play cycle), **Weather** (type, intensity, wind, cloud count, snow accumulation), **Environment** (beach, water, props layout), **Post FX** (each effect on/off and params), **Paper animation** (§7.2 + buttons), **Roof** (lift), **Performance** (quality tier, stats panel, DPR).
- **Export / import preset as JSON** (copy to clipboard and download), saved to localStorage. The final tuned values ship as the defaults.

### 8.4 Hardware hook (stub for v1)
Add an event layer so the paper animation can later be triggered by a real "printed" event from the ESP32 (WebSocket / MQTT / the existing backend). For v1, `printMessage` is called as soon as the message is saved in the database (decided 2026-12-04). The ESP32 already confirms prints through the app's `/api/queue/confirm`; using it is a later step.

## 9. Milestones
Done in the sandbox (`sauvagere-diorama`):
1. **M1 — Geometry and studio**: house from config, orbit controls, studio light, `plans` look. *Check: proportions match the PDF.*
2. **M2 — Materials and post FX**: wood and paint shaders, bevels, AO, DOF, grain, presets, quality tiers.
3. **M3 — Time and weather**: day/night cycle, night windows, clouds, rain, snow, fog, diorama mode.
4. **M4 — Paper animation and debug GUI**: full §7, preset export.

Integration into the app (`sauvagere`), replacing the original single "M5 — PWA integration". It now comes with the app's UI revamp (FigCraft file `Sauvagere App 1.0`, "UPDATE" screens and their comments). All app work happens on a dedicated branch, never on `main`.

5. **M5 — Prepare (sandbox)**: bake the tuned debug preset into the module defaults (`looks.ts`, `paper.ts`, `ground.ts`), so the look survives without the debug panel; add the temperature and the WMO code to the live weather (one Open-Meteo call for the app and the scene); rewrite this section. *Check: the page without `?debug` looks like the tuned sandbox.*
6. **M6 — Move**: import the sandbox's history into `sauvagere` (git subtree). The module goes to `components/house/`; the sandbox (`src/demo`, debug panel, props editor and its dev-only API routes) becomes a `/sandbox` route that only runs under `next dev` (localhost). Leva and the asset tooling are dev dependencies, loaded only by the sandbox. Then archive the `sauvagere-diorama` repo and remove its deployment. *Check: the app is unchanged; `/sandbox` works as before; `/sandbox` returns 404 in a production build.*
7. **M7 — UI revamp, no 3D yet**: the UPDATE screens (palette, flex layout, menu with the user's last message, writing view gradient behind the navbar, Lucide icons, "Télécharger" = install the PWA). History, Tutorial, Welcome, login and join are restyled with the same tokens. Every existing function stays; the note's text logic and fonts don't change. The diorama container shows the poster image. Can ship on its own.
8. **M8 — Diorama on Home**: `HouseScene` in the diorama container, the only element of the Home flex column that changes height. The camera fits the house and island to the container. Rotate, zoom and auto-rotate as in the sandbox. One canvas stays mounted for the whole session and pauses while another view covers it. Portrait only: a "turn your phone" overlay in landscape. Desktop: the same layout in a centred column (~430 px). The app's weather label uses the module's live weather.
9. **M9 — Sending choreography**: one state machine, `idle → sending → sent → idle`, plus `error`.
   - Sending: the button is disabled; back to Home, the camera zooms out; "envoi en cours" with a spinner inside the diorama container, under a subtle gradient.
   - Saved in the database: `printMessage()` plays (back-slot shot, unchanged), and "message envoyé" with a checkmark shows during the print. 3 s after the camera is back, the screen returns to its default state.
   - Error: back to the writing view, the text kept.
   - The 3D ticket uses the printer's rules (Sono font, `lib/receipt-text.ts`, `receipt_layout.yaml`) and keeps the little heart.
   - The slot is empty on load. Another person's message is never shown anywhere.
10. **M10 — Real phones**: fps and battery on recent iPhones and Android phones, desktop, WebGL context loss, reduced motion, the iOS keyboard pinning, bundle budget (§8.2), then deploy.

After each milestone: screenshots, bundle size and fps, then stop for review.

## 10. Acceptance criteria
- The house matches the PDF proportions and colours in the `plans` look.
- Reads as a **handmade wooden object** (grain, matte paint, soft AO, bevels) next to the references.
- ≥ 50 fps on medium quality on a recent mid-range phone. ≥ 60 fps on a laptop.
- All weather types and the full 24 h cycle work and transition smoothly.
- The paper animation plays from the GUI and from `printMessage()`, with every §7.2 parameter live-tweakable.
- No console errors. The scene disposes cleanly (no leaks when the route is changed 10×).

## 11. Reference files
- `docs/references/plans/MTM_CharlesMaison.pdf`: designer's plans (front, sides, back, dimensions, removable roof).
- `docs/references/pinterest/*.jpg`: moodboard (wood, painted roofs, studio photography, stamps, prints, illustration).
- `docs/references/tiny-glade/*.png`: render mood (AO, tilt-shift, night).
- `docs/references/art-direction/*`: scenery and mood (added at M3): low-poly island, bell-jar dioramas, toon lighthouse island, Tolan app screenshot.
- FigCraft file `Sauvagere App 1.0.figcraft` (kept outside the repo): CURRENT and UPDATE screens of the app; the UPDATE comments are the behaviour specs for M7–M9.

## 12. Decisions made
- Scene: **diorama only** (decided after M3, following the new art-direction references); `studio` removed in Dec 2026.
- Props: **3dgarden models only** (the procedural props were removed in Dec 2026).
- Finish: the cream walls are bare wood; every other part is the same wood, painted.
- Roof height, chimneys and slot: measured from the PDF (§4). Confirm with the designer when the physical prototype exists.
- Tower top: square pyramid.
- Weather and daylight: live data for Vaugneray, France (§6.4).
- Printing (after M4): the camera closes in on the slot while the ticket prints, and the ticket always stays hanging from the slot (no tear, no fly-away).
- Integration (2026-12-04): the sandbox moves into the app as a dev-only `/sandbox` route (localhost only); `sauvagere-diorama` is archived after its history is imported. Work happens on a branch, never on `main`.
- The tuned sandbox values are the module defaults (M5).
- One Open-Meteo request, shared by the scene and the app (temperature and WMO code included).
- The 3D ticket prints when the message is saved, not on the ESP32 confirmation. "Message envoyé" shows during the print. On error, back to the writing view.
- No realtime ticket for other people's messages; another person's message is never shown. The slot is empty on load.
- Portrait only; the camera fits the house and island to the container; desktop gets the centred mobile column.
- The 3D ticket text follows the printer's rules and fonts, and keeps the little heart.
- The FigCraft design file stays outside the repo.
