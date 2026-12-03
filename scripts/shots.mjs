// Milestone report: screenshots, plan overlays, fps under mobile emulation, lifecycle checks.
// Usage: next build && next start -p 3100, then `node scripts/shots.mjs [all|shots|env|paper|elev|fps|life]`.
// Uses the installed Microsoft Edge (no browser download).
import { chromium, devices } from 'playwright'
import sharp from 'sharp'
import { mkdirSync, writeFileSync } from 'node:fs'

const URL = process.env.URL ?? 'http://localhost:3100/?debug'
const OUT = process.env.OUT ?? 'reports/m4'
const what = process.argv[2] ?? 'all'
mkdirSync(OUT, { recursive: true })

const browser = await chromium.launch({
  channel: 'msedge',
  headless: true,
  args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11', '--enable-unsafe-webgpu'],
})
const errors = []
const results = {}

/** Opens the demo; standard shots, elevations and baselines pin the studio (the page defaults to the diorama). */
async function open(ctxOpts = {}, mode = 'studio') {
  const ctx = await browser.newContext({ deviceScaleFactor: 1, ...ctxOpts })
  const page = await ctx.newPage()
  page.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && errors.push(`[${m.type()}] ${m.text()}`))
  page.on('pageerror', (e) => errors.push(`[pageerror] ${e.message}`))
  await page.goto(URL)
  await page.waitForFunction(() => window.__house && window.__house.frames >= 1, null, { timeout: 30000 })
  await page.evaluate((m) => window.__demo.setMode(m), mode)
  await page.waitForTimeout(700) // poster fade
  return { ctx, page }
}

const card = (page) => page.locator('[role="img"]').first()
// Fixed conditions (the page defaults to the live clock and weather in Vaugneray).
const setEnv = async (page, e, wait = 2600) => {
  await page.evaluate((e) => window.__demo.setEnv(e), e)
  await page.waitForTimeout(wait)
}
const DAY = { manualTime: true, time: 13, manualWeather: true, type: 'clear', intensity: 1, wind: 2 }
/** Local hour (today) when the sun is at `el` degrees, morning or evening. */
const hourAt = (page, el, evening) =>
  page.evaluate(
    ([el, evening]) => {
      let best = 12
      let err = 1e9
      for (let h = evening ? 12 : 4; h < (evening ? 21 : 12); h += 1 / 60) {
        const d = Math.abs(window.__demo.sun(h).elevation - el)
        if (d < err) (err = d), (best = h)
      }
      return best
    },
    [el, evening],
  )
const shot = (page, s) => page.evaluate((s) => window.__house.setShot(s, 0), s).then(() => page.waitForTimeout(250))

/* ---------- Perspective screenshots ---------- */
if (what === 'all' || what === 'shots') {
  const { ctx, page } = await open({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 })
  await setEnv(page, DAY)
  results.gpu = await page.evaluate(() => {
    const gl = window.__house.gl.getContext()
    const ext = gl.getExtension('WEBGL_debug_renderer_info')
    return gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER)
  })
  for (const s of ['front', 'three-quarter', 'back-three-quarter', 'back', 'top']) {
    await shot(page, s)
    await card(page).screenshot({ path: `${OUT}/shot-${s}.png` })
  }
  await shot(page, 'three-quarter')
  await page.getByRole('button', { name: 'Lift roof' }).click()
  await page.waitForTimeout(1500)
  await card(page).screenshot({ path: `${OUT}/shot-roof-open.png` })
  await page.getByRole('button', { name: 'Close roof' }).click()
  await page.waitForTimeout(1500)
  // Poster for the PWA: the default view (diorama, three-quarter), small JPEG.
  await page.evaluate(() => window.__demo.setMode('diorama'))
  await page.waitForTimeout(1500)
  const buf = await card(page).screenshot()
  await page.evaluate(() => window.__demo.setMode('studio'))
  await sharp(buf).resize({ width: 720 }).jpeg({ quality: 72, mozjpeg: true }).toFile('src/house/assets/poster.jpg')
  // Phone framing
  await ctx.close()
  const phone = await open({ ...devices['Pixel 7'] })
  await setEnv(phone.page, DAY)
  await shot(phone.page, 'three-quarter')
  await phone.page.screenshot({ path: `${OUT}/phone-three-quarter.png` })
  await phone.ctx.close()
}

/* ---------- M3: time of day, weather, diorama ---------- */
if (what === 'all' || what === 'env') {
  const { ctx, page } = await open({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 })
  const times = {
    dawn: await hourAt(page, 1, false),
    golden: await hourAt(page, 4, true),
    blue: await hourAt(page, -6, true),
    night: 21.5,
  }
  results.envTimes = Object.fromEntries(Object.entries(times).map(([k, h]) => [k, `${Math.floor(h)}:${String(Math.round((h % 1) * 60)).padStart(2, '0')}`]))
  const take = async (name, e, s = 'three-quarter', wait) => {
    await setEnv(page, { ...DAY, ...e }, wait)
    await shot(page, s)
    await card(page).screenshot({ path: `${OUT}/env-${name}.png` })
  }
  for (const mode of ['studio', 'diorama']) {
    await page.evaluate((m) => window.__demo.setMode(m), mode)
    await page.waitForTimeout(800)
    const p = mode === 'studio' ? '' : 'diorama-'
    await take(`${p}day`, {})
    await take(`${p}golden`, { time: times.golden })
    await take(`${p}night`, { time: times.night })
    await take(`${p}rain`, { type: 'rain', intensity: 0.8, wind: 5 })
    await take(`${p}snow`, { type: 'snow', intensity: 0.9, wind: 2 }, 'three-quarter', 9000)
    if (mode === 'studio') {
      await take('dawn', { time: times.dawn })
      await take('blue-hour', { time: times.blue })
      await take('cloudy', { type: 'cloudy', intensity: 0.8 })
      await take('fog', { type: 'fog', intensity: 0.9 })
      await take('storm', { type: 'storm', intensity: 1, wind: 12 })
      await take('night-back', { time: times.night }, 'back-three-quarter')
      await page.evaluate(() => window.__demo.setRoofOpen(true))
      await take('night-roof-open', { time: times.night }, 'three-quarter', 3000)
      await page.evaluate(() => window.__demo.setRoofOpen(false))
      await take('rain-back', { type: 'rain', intensity: 0.8, wind: 5 }, 'back-three-quarter')
    } else {
      await take('diorama-night-rain', { time: times.night, type: 'rain', intensity: 0.6 })
      await take('diorama-front', {}, 'front')
    }
  }
  await ctx.close()
  const phone = await open({ ...devices['Pixel 7'] })
  await phone.page.evaluate(() => window.__demo.setMode('diorama'))
  await setEnv(phone.page, { ...DAY, type: 'cloudy', intensity: 0.5 })
  await shot(phone.page, 'three-quarter')
  await phone.page.screenshot({ path: `${OUT}/phone-diorama.png` })
  await setEnv(phone.page, { ...DAY, time: times.night })
  await phone.page.screenshot({ path: `${OUT}/phone-diorama-night.png` })
  await phone.ctx.close()
}


/* ---------- M4: paper ticket ---------- */
const paperState = (page) => page.evaluate(() => window.__house.paper)
/** Waits for the ticket to reach a phase (or later). */
async function waitPhase(page, phases, timeout = 30000) {
  await page.waitForFunction((ph) => ph.includes(window.__house.paper?.phase), phases, { timeout })
}
const MSG = 'Bonjour Mamie !\nOn pense fort à toi.\nGros bisous de Lyon.'
if (what === 'all' || what === 'paper') {
  const { ctx, page } = await open({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 }, 'diorama')
  await setEnv(page, DAY, 4000)
  const paper = {}
  const print = (opts) => page.evaluate(([t, o]) => { window.__done = false; window.__demo.print(t, o).then(() => (window.__done = true)) }, [MSG, opts])
  const done = () => page.waitForFunction(() => window.__done, null, { timeout: 40000 })

  // Prints with the default camera: close-up on the slot while printing, then back.
  const atHold = async (name, opts = {}) => {
    await print(opts)
    await waitPhase(page, ['hold'])
    await page.waitForTimeout(300)
    await card(page).screenshot({ path: `${OUT}/paper-${name}.png` })
    await done()
  }
  await shot(page, 'three-quarter')
  const t0 = Date.now()
  await print({})
  await waitPhase(page, ['feed'])
  await page.waitForTimeout(1200)
  await card(page).screenshot({ path: `${OUT}/paper-closeup-feeding.png` })
  paper.feedState = await paperState(page)
  await waitPhase(page, ['hold'])
  await page.waitForTimeout(300)
  await card(page).screenshot({ path: `${OUT}/paper-closeup-printed.png` })
  await done()
  paper.cycleSeconds = +((Date.now() - t0) / 1000).toFixed(1)
  await page.waitForTimeout(300)
  await card(page).screenshot({ path: `${OUT}/paper-camera-returned.png` })
  // The ticket stays after the print.
  await shot(page, 'back-three-quarter')
  await page.waitForTimeout(300)
  await card(page).screenshot({ path: `${OUT}/paper-stays.png` })
  paper.phaseAfterDone = (await paperState(page)).phase

  // Stiff + curled, soft + long.
  await atHold('stiff-curl', { stiffness: 1, curl: 0.8, stepped: false, feedSpeed: 80 })
  await atHold('soft-long', { stiffness: 0, curl: 0, stepped: false, feedSpeed: 80, paperLength: 200 })
  await page.evaluate(() => window.__demo.clearTicket())

  // Pause / resume.
  await page.evaluate(() => window.__demo.clearTicket())
  await print({ cameraFollow: false })
  await waitPhase(page, ['feed'])
  await page.waitForTimeout(800)
  await page.evaluate(() => window.__demo.pausePrint(true))
  const a = (await paperState(page)).fed
  await page.waitForTimeout(800)
  const b = (await paperState(page)).fed
  await page.evaluate(() => window.__demo.pausePrint(false))
  await page.waitForTimeout(600)
  const c = (await paperState(page)).fed
  paper.pause = { fedAtPause: +a.toFixed(1), fedAfter800msPaused: +b.toFixed(1), fedAfterResume: +c.toFixed(1) }
  await done()

  // Night print, rain print.
  await page.evaluate(() => window.__demo.clearTicket())
  await setEnv(page, { ...DAY, time: 22.5 }, 3500)
  await atHold('night')
  await setEnv(page, { ...DAY, type: 'rain', intensity: 0.7 }, 3500)
  await atHold('rain')

  // Queue: two prints in a row play one after the other.
  await page.evaluate(() => window.__demo.clearTicket())
  await setEnv(page, DAY, 3000)
  const q = await page.evaluate(async () => {
    const order = []
    const a = window.__demo.print('Premier', { cameraFollow: false, stepped: false, feedSpeed: 80 }).then(() => order.push(1))
    const b = window.__demo.print('Second', { cameraFollow: false, stepped: false, feedSpeed: 80 }).then(() => order.push(2))
    const queued = window.__house.paper.queued
    await Promise.all([a, b])
    return { order, queuedRightAfter: queued }
  })
  paper.queue = q
  // Idle after the ticket settles: on-demand rendering stops again.
  await page.waitForTimeout(1500)
  paper.idleFpsAfter = await measure(page, 2000)
  results.paper = paper
  await ctx.close()

  // Phone: fps while printing (CPU 4x), medium tier.
  const phone = await open({ ...devices['Pixel 7'] }, 'diorama')
  const cdp = await phone.ctx.newCDPSession(phone.page)
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
  await setEnv(phone.page, DAY, 5000)
  await phone.page.evaluate(([t]) => { window.__done = false; window.__demo.print(t).then(() => (window.__done = true)) }, [MSG])
  await waitPhase(phone.page, ['feed'])
  results.paper.phonePrintFps = await measure(phone.page, 3000)
  await waitPhase(phone.page, ['hold'], 60000)
  await card(phone.page).screenshot({ path: `${OUT}/paper-phone-closeup.png` })
  await phone.page.waitForFunction(() => window.__done, null, { timeout: 60000 })
  await phone.ctx.close()
}

/* ---------- Orthographic elevations laid over the plans ---------- */
async function baseBox(png, x0 = 0, x1 = Infinity) {
  // Finds the salmon base plate: rows with a long run of salmon pixels.
  const { data, info } = await sharp(png).raw().toBuffer({ resolveWithObject: true })
  const W = info.width, H = info.height, C = info.channels
  const salmon = (x, y) => {
    const i = (y * W + x) * C
    const r = data[i], g = data[i + 1], b = data[i + 2]
    return r > 235 && g > 155 && g < 190 && b > 120 && b < 160
  }
  let top = -1, bottom = -1, left = Infinity, right = -1
  for (let y = Math.floor(H * 0.5); y < H; y++) {
    let run = 0, best = 0, bs = 0, start = 0
    for (let x = x0; x < Math.min(W, x1); x++) {
      if (salmon(x, y)) {
        if (run === 0) start = x
        run++
        if (run > best) (best = run), (bs = start)
      } else run = 0
    }
    if (best > 300) {
      if (top < 0) top = y
      bottom = y
      left = Math.min(left, bs)
      right = Math.max(right, bs + best - 1)
    }
  }
  return { top, bottom, left, right }
}

if (what === 'all' || what === 'elev') {
  const views = [
    { file: 'page4', view: 'front', label: 'front', crop: null, hLeft: -155, baseMm: 310 },
    { file: 'page7', view: 'back', label: 'back', crop: null, hLeft: -155, baseMm: 310 },
    { file: 'page6', view: 'right', label: 'right (east)', crop: [0, 672], hLeft: -85, baseMm: 170 },
    { file: 'page6', view: 'left', label: 'left (west)', crop: [672, 1345], hLeft: -85, baseMm: 170 },
  ]
  const { ctx, page } = await open({ viewport: { width: 1345, height: 897 } })
  // Make the scene fill the viewport for 1:1 pixel mapping.
  await setEnv(page, DAY)
  await page.addStyleTag({ content: '[role="img"]{position:fixed!important;inset:0!important;width:100vw!important;height:100vh!important;border-radius:0!important;z-index:50}' })
  await page.waitForTimeout(500)
  results.elevations = []
  for (const v of views) {
    const plan = `${OUT}/plans/${v.file}.png`
    const [cx0, cx1] = v.crop ?? [0, 1345]
    const b = await baseBox(plan, cx0, cx1)
    const s = (b.right - b.left + 1) / v.baseMm // px per mm
    const W = 1345, H = 897
    const center = [v.hLeft + (W / 2 - b.left) / s, (b.top - H / 2) / s]
    await page.evaluate((e) => window.__house.setElevation(e), { view: v.view, zoom: s, center })
    await page.waitForTimeout(400)
    const render = await page.screenshot()
    await page.evaluate(() => window.__house.setElevation(null))
    // Overlay: plan at 50 % over the render, then crop to the drawing.
    const meta = await sharp(render).metadata()
    if (meta.width !== W || meta.height !== H) console.warn('render size', meta.width, meta.height)
    const planHalf = await sharp(plan).resize(meta.width, meta.height, { fit: 'fill' }).ensureAlpha(0.5).png().toBuffer()
    const left = cx0, width = cx1 - cx0
    const merged = await sharp(render).composite([{ input: planHalf, blend: 'over' }]).png().toBuffer()
    await sharp(merged)
      .extract({ left, top: 120, width, height: 897 - 120 })
      .toFile(`${OUT}/overlay-${v.view}.png`)
    await sharp(render).extract({ left, top: 120, width, height: 897 - 120 }).toFile(`${OUT}/elev-${v.view}.png`)
    results.elevations.push({ view: v.label, pxPerMm: +s.toFixed(3), base: b })
  }
  await ctx.close()
}

/* ---------- FPS: phone emulation, 4x CPU slowdown, continuous rendering (auto-rotate) ---------- */
const ROTATE = 'label:has-text("Auto-rotate") input'
// The checkbox sits below the card: toggle it, then bring the card back on screen
// (off-screen rendering is paused by design).
async function rotate(page, on) {
  await (on ? page.check(ROTATE) : page.uncheck(ROTATE))
  await page.evaluate(() => window.scrollTo(0, 0))
}
async function measure(page, ms = 5000) {
  const f0 = await page.evaluate(() => window.__house.frames)
  await page.waitForTimeout(ms)
  const f1 = await page.evaluate(() => window.__house.frames)
  return +(((f1 - f0) * 1000) / ms).toFixed(1)
}

if (what === 'all' || what === 'fps') {
  results.fps = {}
  for (const q of ['auto', 'medium', 'high']) {
    const { ctx, page } = await open({ ...devices['Pixel 7'] })
    const cdp = await ctx.newCDPSession(page)
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
    await page.selectOption('label:has-text("Quality") select', q)
    await page.waitForTimeout(800)
    const tier = await page.locator('text=/now: /').textContent().catch(() => '')
    await setEnv(page, DAY, 5000) // let the blend from the live weather finish
    const idle = await measure(page, 2000)
    await rotate(page, true)
    await page.waitForTimeout(800)
    const rotating = await measure(page, 5000)
    await rotate(page, false)
    // Heaviest M3 case: diorama (grass, trees) + rain, ambient loop then rotating.
    await page.evaluate(() => window.__demo.setMode('diorama'))
    await setEnv(page, { ...DAY, type: 'rain', intensity: 1, wind: 6 }, 3000)
    const dioramaRainAmbient = await measure(page, 3000)
    await rotate(page, true)
    await page.waitForTimeout(800)
    const dioramaRainRotating = await measure(page, 5000)
    await rotate(page, false)
    const tierAfter = await page.locator('text=/now: /').textContent().catch(() => '')
    results.fps[q] = {
      tier: tier?.trim(),
      idleFps: idle,
      rotatingFps: rotating,
      dioramaRainAmbient,
      dioramaRainRotating,
      tierAfter: tierAfter?.trim(),
      dpr: devices['Pixel 7'].deviceScaleFactor,
    }
    await ctx.close()
  }
}

/* ---------- Lifecycle: off-screen pause, wheel gate, context loss, mount/unmount x10 ---------- */
if (what === 'all' || what === 'life') {
  const { ctx, page } = await open({ viewport: { width: 1280, height: 900 } })
  const cdp = await ctx.newCDPSession(page)
  const life = {}
  await setEnv(page, DAY)

  // Off-screen pause while auto-rotating.
  await rotate(page, true)
  await page.waitForTimeout(500)
  life.onScreenFps = await measure(page, 1500)
  await page.evaluate(() => {
    const d = document.createElement('div')
    d.id = 'spacer'
    d.style.height = '3000px'
    document.querySelector('main').appendChild(d)
    window.scrollTo(0, document.body.scrollHeight)
  })
  await page.waitForTimeout(500)
  const offscreenVisible = await page.evaluate(() => {
    const r = document.querySelector('[role="img"]').getBoundingClientRect()
    return r.bottom > 0 && r.top < innerHeight
  })
  life.offScreenFps = offscreenVisible ? 'card still visible' : await measure(page, 1500)
  await page.evaluate(() => {
    document.getElementById('spacer').remove()
    window.scrollTo(0, 0)
  })
  await page.waitForTimeout(400)
  await rotate(page, false)
  life.warningsBeforeContextLoss = errors.length

  // Wheel gate: scroll passes through before engaging, zooms after a click.
  const box = await card(page).boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.wheel(0, 300)
  await page.waitForTimeout(300)
  life.scrollBeforeEngage = await page.evaluate(() => window.scrollY)
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.waitForTimeout(200)
  const b2 = await card(page).boundingBox()
  await page.mouse.click(b2.x + b2.width / 2, b2.y + b2.height / 2)
  await page.mouse.wheel(0, 300)
  await page.waitForTimeout(300)
  life.scrollAfterEngage = await page.evaluate(() => window.scrollY)

  // Context loss + restore.
  const before = await page.evaluate(() => window.__house.frames)
  await page.evaluate(() => {
    const ext = window.__house.gl.getContext().getExtension('WEBGL_lose_context')
    window.__lose = ext
    ext.loseContext()
  })
  await page.waitForTimeout(500)
  const posterDuringLoss = await page.evaluate(() => getComputedStyle(document.querySelector('[role="img"] img')).opacity)
  await page.evaluate(() => window.__lose.restoreContext())
  await page.waitForTimeout(1000)
  await shot(page, 'front')
  const after = await page.evaluate(() => window.__house.frames)
  life.contextLoss = { posterOpacityDuringLoss: posterDuringLoss, framesAfterRestore: after - before }
  await card(page).screenshot({ path: `${OUT}/after-context-restore.png` })

  life.warningsAfterContextLoss = errors.length
  // Mount / unmount x10, then compare heap.
  const heap = async () => {
    await cdp.send('HeapProfiler.collectGarbage')
    return (await cdp.send('Runtime.getHeapUsage')).usedSize
  }
  const h0 = await heap()
  for (let i = 0; i < 10; i++) {
    await page.getByRole('button', { name: 'Unmount scene' }).click()
    await page.waitForTimeout(300)
    await page.getByRole('button', { name: 'Mount scene' }).click()
    // The button sits below the card: bring the card back on screen (off-screen = paused).
    await page.evaluate(() => window.scrollTo(0, 0))
    await page.waitForFunction(() => window.__house && window.__house.frames >= 1, null, { timeout: 20000 })
    await page.waitForTimeout(300)
  }
  const h1 = await heap()
  life.mount10x = { heapBeforeMB: +(h0 / 1e6).toFixed(1), heapAfterMB: +(h1 / 1e6).toFixed(1) }
  life.warningsAfterMount10x = errors.length
  results.lifecycle = life
  await ctx.close()
}

/* ---------- Scenery M1: 3dgarden prop candidates (sandbox test bed) ---------- */
// OUT=reports/scenery-m1 node scripts/shots.mjs props
const ROLES = ['big-tree', 'small-tree', 'bush', 'grass', 'flowers', 'rock', 'extra']
const propsReady = (page) =>
  page.waitForFunction(() => (window.__house.scene.getObjectByName('prop-testbed')?.children.length ?? 0) > 0, null, { timeout: 30000 })
const setProps = async (page, p, wait = 900) => {
  await page.evaluate((p) => window.__props.set(p), p)
  await page.waitForTimeout(wait)
}
const frameRow = async (page, role, polar) => {
  await page.evaluate(
    async ([role, polar]) => {
      const f = window.__props.frame(role)
      // An eased move: a 0 ms jump gets clamped by the orbit controls' min distance.
      await window.__house.closeUp(f.point, f.half, { azimuth: role === 'all' ? -0.35 : 0, polar }, 500)
    },
    [role, polar],
  )
  await page.waitForTimeout(500)
}
/** Triangles and draw calls of the test bed as drawn (instances included). */
const propStats = (page) =>
  page.evaluate(() => {
    const g = window.__house.scene.getObjectByName('prop-testbed')
    let tris = 0
    let draws = 0
    g?.traverse((o) => {
      if (!o.isMesh) return
      const geo = o.geometry
      const n = (geo.index ? geo.index.count : geo.attributes.position.count) / 3
      tris += n * (o.isInstancedMesh ? o.count : 1)
      draws++
    })
    return { triangles: tris, drawCalls: draws }
  })

if (what === 'props' || what === 'props-lineups') {
  const { ctx, page } = await open({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 }, 'diorama')
  await setEnv(page, DAY)
  await setProps(page, { enabled: true, lineup: 'off', material: 'original' }, 300)
  await propsReady(page)
  results.props = { sets: {} }
  for (const role of ROLES) {
    const polar = role === 'big-tree' || role === 'small-tree' ? 1.36 : 1.25
    for (const material of ['original', 'recoloured']) {
      await setProps(page, { lineup: role, material })
      await frameRow(page, role, polar)
      await card(page).screenshot({ path: `${OUT}/lineup-${role}-${material}.png` })
    }
  }
  if (what === 'props-lineups') {
    await ctx.close()
  } else {
  for (const material of ['original', 'recoloured']) {
    await setProps(page, { lineup: 'all', material })
    await frameRow(page, 'all', 1.15)
    await card(page).screenshot({ path: `${OUT}/lineup-all-${material}.png` })
  }
  // Sample set (first candidate per role) around the house.
  for (const material of ['original', 'recoloured']) {
    await setProps(page, { lineup: 'off', material })
    for (const s of ['three-quarter', 'front', 'back-three-quarter', 'top']) {
      await shot(page, s)
      await card(page).screenshot({ path: `${OUT}/set-${s}-${material}.png` })
    }
    results.props.sets[material] = await propStats(page)
  }
  await setProps(page, { enabled: false })
  await shot(page, 'three-quarter')
  await card(page).screenshot({ path: `${OUT}/before-procedural-props.png` })
  await ctx.close()

  // FPS on a phone (Pixel 7, CPU 4x, auto tier), rotating: built-in props vs 3dgarden set.
  results.props.fps = {}
  for (const material of ['procedural', 'original', 'recoloured']) {
    const { ctx, page } = await open({ ...devices['Pixel 7'] }, 'diorama')
    const cdp = await ctx.newCDPSession(page)
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
    await setEnv(page, DAY, 4000)
    if (material !== 'procedural') {
      await setProps(page, { enabled: true, lineup: 'off', material }, 300)
      await propsReady(page)
      await page.waitForTimeout(1500)
    }
    await rotate(page, true)
    await page.waitForTimeout(800)
    const rotating = await measure(page, 5000)
    await rotate(page, false)
    const tier = await page.locator('text=/now: /').textContent().catch(() => '')
    results.props.fps[material] = { rotatingFps: rotating, tier: tier?.trim() }
    await ctx.close()
  }
  }
}

await browser.close()
results.consoleErrorsAndWarnings = errors
writeFileSync(`${OUT}/results.json`, JSON.stringify(results, null, 2))
console.log(JSON.stringify(results, null, 2))
