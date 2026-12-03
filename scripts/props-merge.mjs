// Scenery props → one GLB for the house (src/house/assets/scenery-props.glb).
// Usage: node scripts/props-merge.mjs [public/sandbox-props public/sandbox-props/manifest.json src/house/assets/scenery-props.glb]
// Reads the picked 3dgarden models (Draco) listed in the manifest; writes meshopt (level high, quantized),
// one node per model named by its slug, origin on the ground, one shared material and texture.
import { readFileSync } from 'node:fs'
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { mergeDocuments, unpartition, dedup, prune, meshopt, flatten } from '@gltf-transform/functions'
import draco3d from 'draco3dgltf'
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer'

const [dir = 'public/sandbox-props', manifestPath = dir + '/manifest.json', out = 'src/house/assets/scenery-props.glb'] = process.argv.slice(2)
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(),
  'meshopt.encoder': MeshoptEncoder,
  'meshopt.decoder': MeshoptDecoder,
})
const picks = Object.entries(manifest.roles).flatMap(([role, list]) => list.map((c) => ({ role, ...c })))
const doc = await io.read(`${dir}/${picks[0].file}`)
const target = doc
for (const [i, c] of picks.entries()) {
  const src = i === 0 ? doc : await io.read(`${dir}/${c.file}`)
  if (i > 0) mergeDocuments(target, src)
}
const root = target.getRoot()
// One scene: move every top-level node of the merged scenes into the first.
const [scene, ...rest] = root.listScenes()
for (const s of rest) { for (const n of s.listChildren()) scene.addChild(n); s.dispose() }
await target.transform(flatten())
// Mesh nodes in input order ↔ picks.
const meshNodes = scene.listChildren().filter((n) => n.getMesh())
if (meshNodes.length !== picks.length) throw new Error(`expected ${picks.length} mesh nodes, got ${meshNodes.length}`)
meshNodes.forEach((n, i) => {
  const c = picks[i]
  n.setName(c.slug)
  n.getMesh().setName(c.slug)
  const [x, y, z] = n.getTranslation()
  // Stand on the ground: origin at the base (get_model's stand-on-ground lift baked in).
  n.setTranslation([x, y + c.standOnGroundLift_m, z])
  n.setExtras({ role: c.role, title: c.title, size_m: c.size_m, triangles: c.triangles, source: 'https://www.3dgarden.app/model/' + c.slug })
})
for (const n of scene.listChildren()) if (!n.getMesh()) n.dispose()
await target.transform(unpartition(), dedup(), prune(), meshopt({ encoder: MeshoptEncoder, level: 'high' }))
root.getAsset().extras = { source: '3dgarden.app free library (licence https://www.3dgarden.app/licence)', units: 'metres; scale 1:50 in the scene (x20 mm)', picked: manifest.picked }
// Draco is gone (meshopt instead): drop the extension.
for (const e of root.listExtensionsUsed()) if (e.extensionName === 'KHR_draco_mesh_compression') e.dispose()
await io.write(out, target)
const r = root
console.log({ nodes: scene.listChildren().map((n) => n.getName()), materials: r.listMaterials().length, textures: r.listTextures().map((t) => `${t.getMimeType()} ${t.getImage().byteLength}B`), meshes: r.listMeshes().length, ext: r.listExtensionsUsed().map((e) => e.extensionName) })
