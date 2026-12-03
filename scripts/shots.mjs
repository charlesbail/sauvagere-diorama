// Milestone report: screenshots, plan overlays, fps under mobile emulation, lifecycle checks.
// Usage: next build && next start -p 3100, then `node scripts/shots.mjs [all|shots|elev|fps|life]`.
// Uses the installed Microsoft Edge (no browser download).
import { chromium, devices } from 'playwright'
import sharp from 'sharp'
import { mkdirSync, writeFileSync } from 'node:fs'

const URL = process.env.URL ?? 'http://localhost:3100/?debug'
const OUT = process.env.OUT ?? 'reports/m2'
const what = process.argv[2] ?? 'all'
mkdirSync(OUT, { recursive: true })

const browser = await chromium.launch({
  channel: 'msedge',
  headless: true,
  args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11', '--enable-unsafe-webgpu'],
})
const errors = []
const results = {}

async function open(ctxOpts = {}) {
  const ctx = await browser.newContext({ deviceScaleFactor: 1, ...ctxOpts })
  const page = await ctx.newPage()
  page.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && errors.push(`[${m.type()}] ${m.text()}`))
  page.on('pageerror', (e) => errors.push(`[pageerror] ${e.message}`))
  await page.goto(URL)
  await page.waitForFunction(() => window.__house && window.__house.frames >= 1, null, { timeout: 30000 })
  await page.waitForTimeout(700) // poster fade
  return { ctx, page }
}

const card = (page) => page.locator('[role="img"]').first()
const shot = (page, s) => page.evaluate((s) => window.__house.setShot(s, 0), s).then(() => page.waitForTimeout(250))

/* ---------- Perspective screenshots ---------- */
if (what === 'all' || what === 'shots') {
  const { ctx, page } = await open({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 })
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
  // Poster for the PWA: three-quarter view, small JPEG.
  const buf = await card(page).screenshot()
  await sharp(buf).resize({ width: 720 }).jpeg({ quality: 72, mozjpeg: true }).toFile('src/house/assets/poster.jpg')
  // Phone framing
  await ctx.close()
  const phone = await open({ ...devices['Pixel 7'] })
  await shot(phone.page, 'three-quarter')
  await phone.page.screenshot({ path: `${OUT}/phone-three-quarter.png` })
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
    await page.selectOption('select >> nth=1', q)
    await page.waitForTimeout(800)
    const tier = await page.locator('text=/now: /').textContent().catch(() => '')
    const idle = await measure(page, 2000)
    await page.check('input[type=checkbox]')
    await page.waitForTimeout(800)
    const rotating = await measure(page, 5000)
    await page.uncheck('input[type=checkbox]')
    results.fps[q] = { tier: tier?.trim(), idleFps: idle, rotatingFps: rotating, dpr: devices['Pixel 7'].deviceScaleFactor }
    await ctx.close()
  }
}

/* ---------- Lifecycle: off-screen pause, wheel gate, context loss, mount/unmount x10 ---------- */
if (what === 'all' || what === 'life') {
  const { ctx, page } = await open({ viewport: { width: 1280, height: 900 } })
  const cdp = await ctx.newCDPSession(page)
  const life = {}

  // Off-screen pause while auto-rotating.
  await page.check('input[type=checkbox]')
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
  await page.uncheck('input[type=checkbox]')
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
    await page.waitForFunction(() => window.__house && window.__house.frames >= 1, null, { timeout: 20000 })
    await page.waitForTimeout(300)
  }
  const h1 = await heap()
  life.mount10x = { heapBeforeMB: +(h0 / 1e6).toFixed(1), heapAfterMB: +(h1 / 1e6).toFixed(1) }
  life.warningsAfterMount10x = errors.length
  results.lifecycle = life
  await ctx.close()
}

await browser.close()
results.consoleErrorsAndWarnings = errors
writeFileSync(`${OUT}/results.json`, JSON.stringify(results, null, 2))
console.log(JSON.stringify(results, null, 2))
