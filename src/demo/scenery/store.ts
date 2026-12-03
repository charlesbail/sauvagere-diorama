import { useSyncExternalStore } from 'react'
import { scenery as fileLayout } from '@/src/house/config/scenery'
import { cellCentre, nextId, normalise, defaultScale, sortLayout, type SceneryProp } from './format'
import { seedLayout } from './seed'

/*
 * Layout editor state (sandbox only), shared by the page panel and the in-canvas editor.
 * Kept on globalThis so hot reloads (including the one a Save triggers in scenery.ts) don't
 * reset the layout, the selection, the undo history or the camera the editor saved.
 */

export type GizmoMode = 'translate' | 'rotate' | 'scale'

export interface EditorState {
  editing: boolean
  layout: SceneryProp[]
  /** Layout as last loaded from / saved to scenery.ts. */
  saved: SceneryProp[]
  dirty: boolean
  selected: string | null
  /** Model to drop on the next ground click (place mode), or null. */
  placing: string | null
  mode: GizmoMode
  /** Translation snap in mm (0 = off); rotation snaps to 15° when on. */
  snap: number
  /** The gizmo is being dragged. */
  dragging: boolean
  status: string
  /** scenery.ts changed on disk while there were unsaved edits. */
  fileChanged: boolean
}

interface Store {
  state: EditorState
  undo: SceneryProp[][]
  redo: SceneryProp[][]
  listeners: Set<() => void>
  /** Camera view saved when entering the editor (owned by the in-canvas editor). */
  view: unknown
}

const same = (a: SceneryProp[], b: SceneryProp[]) => JSON.stringify(sortLayout(a.map(normalise))) === JSON.stringify(sortLayout(b.map(normalise)))

const g = globalThis as unknown as { __sceneryEditor?: Store }
const initial = fileLayout.length ? fileLayout : seedLayout()
const store: Store = (g.__sceneryEditor ??= {
  state: {
    editing: false,
    layout: initial,
    saved: fileLayout,
    dirty: !same(initial, fileLayout),
    selected: null,
    placing: null,
    mode: 'translate',
    snap: 0,
    dragging: false,
    status: fileLayout.length ? '' : 'scenery.ts is empty: showing the previous hand-placed set (Save writes it).',
    fileChanged: false,
  },
  undo: [],
  redo: [],
  listeners: new Set(),
  view: null,
})

// scenery.ts re-evaluated (hot reload after a Save, or a hand edit): adopt it unless there are unsaved edits.
if (!same(store.state.saved, fileLayout) && fileLayout.length) {
  const s = store.state
  if (same(s.layout, fileLayout)) store.state = { ...s, saved: fileLayout, dirty: false, fileChanged: false }
  else if (!s.dirty) store.state = { ...s, layout: fileLayout, saved: fileLayout, dirty: false, selected: fileLayout.some((p) => p.id === s.selected) ? s.selected : null }
  else store.state = { ...s, saved: fileLayout, fileChanged: true, status: 'scenery.ts changed on disk; Revert loads it (your edits would be lost).' }
}

export const editorStore = store

export function getEditor() {
  return store.state
}

function emit() {
  store.listeners.forEach((l) => l())
}

export function setEditor(patch: Partial<EditorState>) {
  store.state = { ...store.state, ...patch }
  emit()
}

export function subscribeEditor(l: () => void) {
  store.listeners.add(l)
  return () => void store.listeners.delete(l)
}

export function useEditor() {
  return useSyncExternalStore(subscribeEditor, getEditor, getEditor)
}

/* ---------- Edits (undoable) ---------- */

function commit(layout: SceneryProp[], extra: Partial<EditorState> = {}, before = store.state.layout) {
  store.undo.push(before)
  if (store.undo.length > 200) store.undo.shift()
  store.redo = []
  store.state = { ...store.state, ...extra, layout, dirty: !same(layout, store.state.saved), status: '' }
  emit()
}

/** Live change while dragging (no history entry); `endDrag` records one. */
let dragStart: SceneryProp[] | null = null
export function beginDrag() {
  dragStart = store.state.layout
  setEditor({ dragging: true })
}
export function dragTo(id: string, patch: Partial<SceneryProp>) {
  store.state = { ...store.state, layout: store.state.layout.map((p) => (p.id === id ? { ...p, ...patch } : p)) }
  emit()
}
export function endDrag() {
  const before = dragStart
  dragStart = null
  if (before && before !== store.state.layout) commit(store.state.layout.map((p) => normalise(p)), { dragging: false }, before)
  else setEditor({ dragging: false })
}

export function updateProp(id: string, patch: Partial<SceneryProp>) {
  commit(store.state.layout.map((p) => (p.id === id ? normalise({ ...p, ...patch }) : p)))
}

export function moveToCell(id: string, cell: string) {
  const c = cellCentre(cell)
  if (!c) return false
  updateProp(id, c)
  return true
}

export function addProp(model: string, x: number, z: number) {
  const layout = store.state.layout
  const p = normalise({ id: nextId(model, layout), model, x, z, rot: Math.random() * 360, scale: defaultScale(model) })
  commit([...layout, p], { selected: p.id })
}

export function deleteSelected() {
  const id = store.state.selected
  if (!id) return
  commit(
    store.state.layout.filter((p) => p.id !== id),
    { selected: null },
  )
}

export function duplicateSelected() {
  const src = store.state.layout.find((p) => p.id === store.state.selected)
  if (!src) return
  const p = normalise({ ...src, id: nextId(src.model, store.state.layout), x: src.x + 12, z: src.z + 12 })
  commit([...store.state.layout, p], { selected: p.id })
}

function exists(list: SceneryProp[], id: string | null) {
  return id && list.some((p) => p.id === id) ? id : null
}

export function undo() {
  const prev = store.undo.pop()
  if (!prev) return
  store.redo.push(store.state.layout)
  store.state = { ...store.state, layout: prev, dirty: !same(prev, store.state.saved), selected: exists(prev, store.state.selected), status: '' }
  emit()
}

export function redo() {
  const next = store.redo.pop()
  if (!next) return
  store.undo.push(store.state.layout)
  store.state = { ...store.state, layout: next, dirty: !same(next, store.state.saved), selected: exists(next, store.state.selected), status: '' }
  emit()
}

/* ---------- File (dev API route) ---------- */

export async function save() {
  setEditor({ status: 'Saving…' })
  try {
    const res = await fetch('/api/scenery', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ layout: store.state.layout }) })
    const body = await res.json()
    if (!res.ok) throw new Error(body.error ?? res.statusText)
    const saved = body.layout as SceneryProp[]
    // Keep the in-memory objects when nothing changed (no re-render of the scene).
    const layout = same(saved, store.state.layout) ? store.state.layout : saved
    setEditor({ layout, saved, dirty: false, fileChanged: false, status: body.written ? `Saved ${saved.length} props to scenery.ts` : 'No changes to save' })
  } catch (e) {
    setEditor({ status: `Save failed: ${(e as Error).message}` })
  }
}

export async function revert() {
  setEditor({ status: 'Loading…' })
  try {
    const res = await fetch('/api/scenery', { cache: 'no-store' })
    const body = await res.json()
    if (!res.ok) throw new Error(body.error ?? res.statusText)
    const saved = body.layout as SceneryProp[]
    commit(saved, { saved, selected: exists(saved, store.state.selected) })
    setEditor({ dirty: false, fileChanged: false, status: `Reverted to scenery.ts (${saved.length} props). Ctrl+Z brings the edits back.` })
  } catch (e) {
    setEditor({ status: `Revert failed: ${(e as Error).message}` })
  }
}
