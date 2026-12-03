import { BufferGeometry, DoubleSide, Float32BufferAttribute, Mesh, MeshStandardMaterial, type Material, type Texture } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import propsGlb from '@/src/house/assets/scenery-props.glb'
import { CANDIDATES, ROLES, type Candidate, type Role } from './store'

/* The picked 3dgarden props, loaded once (shared by the test bed and the layout editor). */

/** 1 m in the model = 20 mm (house door 42 mm ≈ 2.1 m). */
export const SCALE = 20
export const CASTS: Role[] = ['big-tree', 'small-tree', 'bush', 'rock', 'extra']

let merged: Promise<Map<string, Loaded>> | null = null

export interface Loaded {
  c: Candidate
  /** Baked at 1:50, standing on y = 0. */
  geometry: BufferGeometry
  original: Material
  map: Texture | null
}

/**
 * Copy with float attributes. The GLB is quantized (normalized int16 positions, dequantized by the
 * node's transform): baking that transform into int attributes would clamp them.
 */
function toFloat(src: BufferGeometry): BufferGeometry {
  const g = new BufferGeometry()
  if (src.index) g.setIndex(Array.from(src.index.array as ArrayLike<number>))
  for (const [name, a] of Object.entries(src.attributes)) {
    const out = new Float32Array(a.count * a.itemSize)
    for (let i = 0; i < a.count; i++) for (let k = 0; k < a.itemSize; k++) out[i * a.itemSize + k] = a.getComponent(i, k)
    g.setAttribute(name, new Float32BufferAttribute(out, a.itemSize))
  }
  return g
}

/**
 * The picked props, from the one meshopt GLB in src/house/assets (made by scripts/props-merge.mjs):
 * one node per model, named by its slug, origin already on the ground. Decoded locally.
 */
export function loadMerged(): Promise<Map<string, Loaded>> {
  merged ??= new GLTFLoader()
    .setMeshoptDecoder(MeshoptDecoder)
    .loadAsync(propsGlb)
    .then((gltf) => {
      gltf.scene.updateMatrixWorld(true)
      const out = new Map<string, Loaded>()
      for (const c of ROLES.flatMap((r) => CANDIDATES[r])) {
        const node = gltf.scene.getObjectByName(c.slug) as Mesh | undefined
        if (!node?.isMesh) throw new Error(`scenery-props.glb has no mesh "${c.slug}"`)
        const g = toFloat(node.geometry).applyMatrix4(node.matrixWorld)
        g.scale(SCALE, SCALE, SCALE)
        g.computeBoundingBox()
        const mat = node.material as MeshStandardMaterial
        mat.side = DoubleSide
        out.set(c.slug, { c, geometry: g, original: mat, map: mat.map ?? null })
      }
      return out
    })
  return merged
}

