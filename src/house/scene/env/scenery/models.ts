import { BufferGeometry, DoubleSide, Float32BufferAttribute, type Material, type Mesh, type MeshStandardMaterial, type Texture } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import propsGlb from '../../../assets/scenery-props.glb'
import type { WoodUniforms } from '../../woodMaterial'
import { createWoodMaterial, setFinish } from '../../woodMaterial'
import { setWood } from '../../geometry'
import { bakePaletteColors } from './recolour'

/*
 * The 3dgarden props (3dgarden.app free library), from the one meshopt GLB in src/house/assets
 * made by scripts/props-merge.mjs: one node per model, named by its slug, its role in the node
 * extras, origin already on the ground. Decoded locally, loaded once per page.
 */

/** 1 m in the model = 20 mm (house door 42 mm ≈ 2.1 m). */
export const SCALE = 20
/** Roles that cast shadows (grass and flowers only receive). */
export const CASTS = ['big-tree', 'small-tree', 'bush', 'rock', 'extra']

export interface PropModel {
  slug: string
  role: string
  /** Baked at 1:50, standing on y = 0. */
  geometry: BufferGeometry
  original: Material
  map: Texture | null
}

let merged: Promise<Map<string, PropModel>> | null = null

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

/** Every model in scenery-props.glb, by slug. */
export function loadPropModels(): Promise<Map<string, PropModel>> {
  merged ??= new GLTFLoader()
    .setMeshoptDecoder(MeshoptDecoder)
    .loadAsync(propsGlb)
    .then((gltf) => {
      gltf.scene.updateMatrixWorld(true)
      const out = new Map<string, PropModel>()
      gltf.scene.traverse((o) => {
        const node = o as Mesh
        if (!node.isMesh) return
        const g = toFloat(node.geometry).applyMatrix4(node.matrixWorld)
        g.scale(SCALE, SCALE, SCALE)
        g.computeBoundingBox()
        const mat = node.material as MeshStandardMaterial
        mat.side = DoubleSide
        out.set(node.name, { slug: node.name, role: String(node.userData.role ?? 'extra'), geometry: g, original: mat, map: mat.map ?? null })
      })
      return out
    })
  return merged
}

/** House look: palette vertex colours baked from the atlas, drawn with the painted-wood material. */
export function paintModel(m: PropModel, uniforms: WoodUniforms, detail: 0 | 1) {
  const geometry = m.geometry.clone()
  bakePaletteColors(geometry, m.map)
  setWood(geometry, { grain: [0, 1, 0], seed: (m.slug.length * 0.137) % 1 })
  const material = createWoodMaterial(uniforms, detail)
  material.vertexColors = true
  material.color.set('#ffffff')
  material.roughness = 0.85
  material.side = DoubleSide
  setFinish(material, 'paint')
  return { geometry, material }
}
