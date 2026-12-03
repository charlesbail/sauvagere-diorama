// Bundle report: initial JS of the page vs. the lazy 3D chunks, split by package.
// Needs `ANALYZE=1 next build` first (writes .next/analyze/client.json).
import { readFileSync } from 'node:fs'

const report = JSON.parse(readFileSync(`${process.env.NEXT_DIST_DIR || '.next'}/analyze/client.json`, 'utf8'))
const kb = (b) => (b / 1024).toFixed(1) + ' KB'

const isInitial = (c) => c.isInitialByEntrypoint && Object.keys(c.isInitialByEntrypoint).length > 0
const initial = report.filter(isInitial)
// Demo-only lazy chunks (debug GUI) are not part of the house module.
const isDemo = (c) => leaves(c).some((m) => /src\/demo|node_modules\/leva\//.test(m.path ?? ''))
const lazyAll = report.filter((c) => !isInitial(c))
const demo = lazyAll.filter(isDemo)
const lazy = lazyAll.filter((c) => !isDemo(c))

function bucket(path) {
  const m = path.match(/node_modules\/((?:@[^/]+\/)?[^/]+)/g)
  if (m) return m[m.length - 1].replace('node_modules/', '')
  if (path.includes('src/house')) return 'src/house (our code)'
  return 'other'
}

function leaves(node, out = []) {
  if (node.groups?.length) node.groups.forEach((g) => leaves(g, out))
  else out.push(node)
  return out
}

const byPkg = new Map()
for (const c of lazy) {
  for (const m of leaves(c)) {
    const k = bucket(m.path ?? m.label ?? '')
    byPkg.set(k, (byPkg.get(k) ?? 0) + (m.gzipSize ?? 0))
  }
}

const sum = (xs) => xs.reduce((a, c) => a + c.gzipSize, 0)
const totalLazy = sum(lazy)
const three = byPkg.get('three') ?? 0

const page = initial.filter((c) => /app\/page-/.test(c.label))
console.log('Page chunk of / (gzip):  ', kb(sum(page)), '(+ Next/React baseline; see "First Load JS" in next build)')
console.log('Lazy 3D chunks (gzip):  ', kb(totalLazy))
console.log('  three.js:             ', kb(three))
console.log('  scene chunk excl. three:', kb(totalLazy - three), '(budget 250 KB)')
console.log('\nLazy chunks by package (gzip, estimated per module):')
;[...byPkg.entries()].sort((a, b) => b[1] - a[1]).forEach(([k, v]) => v > 300 && console.log('  ' + k.padEnd(28) + kb(v)))
const threeInInitial = initial.some((c) => leaves(c).some((m) => /node_modules\/three\//.test(m.path ?? '')))
console.log('\nthree.js in initial bundle:', threeInInitial ? 'YES (bad)' : 'no')
