'use client'

import { useEffect, useState } from 'react'
import { setProps } from '../props/store'
import { MODELS, cellOf, type SceneryProp } from './format'
import {
  deleteSelected,
  duplicateSelected,
  getEditor,
  moveToCell,
  redo,
  revert,
  save,
  setEditor,
  undo,
  updateProp,
  useEditor,
  type GizmoMode,
} from './store'

/*
 * Layout editor controls (sandbox debug panel): edit toggle, place, gizmo mode, snap, the
 * selected prop's numbers, Save / Revert to src/house/config/scenery.ts through the dev API route.
 */

const MODES: { id: GizmoMode; label: string; key: string }[] = [
  { id: 'translate', label: 'Move', key: 'W' },
  { id: 'rotate', label: 'Rotate', key: 'E' },
  { id: 'scale', label: 'Scale', key: 'R' },
]
const SNAPS = [
  { v: 0, label: 'off' },
  { v: 4, label: '4 mm' },
  { v: 16, label: '16 mm' },
  { v: 32, label: '½ cell' },
]

export function EditorPanel() {
  const s = useEditor()
  const selected = s.layout.find((p) => p.id === s.selected) ?? null

  // Keys (only while editing, and not while typing in a field).
  useEffect(() => {
    if (!s.editing) return
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return
      const k = e.key.toLowerCase()
      const mod = e.ctrlKey || e.metaKey
      if (mod && k === 'z') (e.shiftKey ? redo : undo)()
      else if (mod && k === 'y') redo()
      else if (mod && k === 's') void save()
      else if (mod || e.altKey) return
      else if (k === 'delete' || k === 'backspace') deleteSelected()
      else if (k === 'd') duplicateSelected()
      else if (k === 'w') setEditor({ mode: 'translate' })
      else if (k === 'e') setEditor({ mode: 'rotate' })
      else if (k === 'r') setEditor({ mode: 'scale' })
      else if (k === 'escape') setEditor(getEditor().placing ? { placing: null } : { selected: null })
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [s.editing])

  // Closing the tab with unsaved changes asks first.
  useEffect(() => {
    if (!s.dirty) return
    const onUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', onUnload)
    return () => window.removeEventListener('beforeunload', onUnload)
  }, [s.dirty])

  const toggle = () => {
    if (!s.editing) setProps({ enabled: true, lineup: 'off' })
    setEditor({ editing: !s.editing, placing: null })
  }

  return (
    <section className="grid gap-2 rounded-2xl bg-white/70 p-3 text-sm shadow-sm" aria-label="Scenery layout editor">
      <div className="flex flex-wrap items-center gap-2">
        <button className="btn" aria-pressed={s.editing} onClick={toggle}>
          {s.editing ? 'Done editing' : 'Edit layout'}
        </button>
        <button className="btn" disabled={!s.dirty} onClick={() => void save()} title="Write the layout to src/house/config/scenery.ts (Ctrl+S)">
          Save
        </button>
        <button
          className="btn btn-ghost"
          onClick={() => {
            if (!s.dirty || window.confirm('Discard the unsaved layout changes and reload scenery.ts?')) void revert()
          }}
        >
          Revert
        </button>
        {s.dirty && (
          <span className="rounded-full bg-[#F4A88A]/40 px-2 py-0.5 text-xs font-semibold text-[#232B5D]" data-testid="unsaved">
            ● unsaved changes
          </span>
        )}
        <span className="ml-auto text-xs opacity-60">{s.layout.length} props</span>
      </div>

      {s.editing && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1">
              Place
              <select
                className="field"
                value={s.placing ?? ''}
                onChange={(e) => setEditor({ placing: e.target.value || null, selected: e.target.value ? null : s.selected })}
              >
                <option value="">— select —</option>
                {MODELS.map((m) => (
                  <option key={m.slug} value={m.slug}>
                    {m.title}
                  </option>
                ))}
              </select>
            </label>
            <span className="mx-1 h-5 w-px bg-black/10" />
            {MODES.map((m) => (
              <button key={m.id} className="btn btn-sm" aria-pressed={s.mode === m.id} onClick={() => setEditor({ mode: m.id })}>
                {m.label} <kbd className="opacity-60">{m.key}</kbd>
              </button>
            ))}
            <label className="flex items-center gap-1">
              Snap
              <select className="field" value={s.snap} onChange={(e) => setEditor({ snap: Number(e.target.value) })}>
                {SNAPS.map((o) => (
                  <option key={o.v} value={o.v}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
            <button className="btn btn-sm" disabled={!s.selected} onClick={duplicateSelected} title="D">
              Duplicate
            </button>
            <button className="btn btn-sm" disabled={!s.selected} onClick={deleteSelected} title="Delete">
              Delete
            </button>
            <button className="btn btn-sm" onClick={undo} title="Ctrl+Z">
              Undo
            </button>
          </div>

          {selected ? (
            <Readout p={selected} />
          ) : (
            <p className="text-xs opacity-60">
              {s.placing ? 'Click the ground to drop it (Esc to stop placing).' : 'Click a prop to select it. Del deletes, D duplicates, Ctrl+Z undoes, W/E/R switch the gizmo.'}
            </p>
          )}
        </>
      )}
      {s.status && <p className="text-xs opacity-70">{s.status}</p>}
    </section>
  )
}

/* ---------- Selected prop: model, x, z, rot, scale, cell (editable) ---------- */

function Readout({ p }: { p: SceneryProp }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-white/80 px-3 py-2 tabular-nums" data-testid="readout">
      <span className="font-mono text-xs opacity-60">{p.id}</span>
      <label className="flex items-center gap-1">
        model
        <select className="field" value={p.model} onChange={(e) => updateProp(p.id, { model: e.target.value })}>
          {MODELS.map((m) => (
            <option key={m.slug} value={m.slug}>
              {m.title}
            </option>
          ))}
        </select>
      </label>
      <Num label="x" value={p.x} onCommit={(x) => updateProp(p.id, { x })} />
      <Num label="z" value={p.z} onCommit={(z) => updateProp(p.id, { z })} />
      <Num label="rot" value={p.rot} onCommit={(rot) => updateProp(p.id, { rot })} />
      <Num label="scale" value={p.scale} step={0.05} onCommit={(scale) => scale > 0 && updateProp(p.id, { scale })} />
      <Field label="cell" value={cellOf(p.x, p.z)} width="3.2rem" onCommit={(c) => moveToCell(p.id, c)} />
    </div>
  )
}

function Num({ label, value, step = 1, onCommit }: { label: string; value: number; step?: number; onCommit: (v: number) => void }) {
  const shown = String(Math.round(value * 100) / 100)
  return (
    <Field
      label={label}
      value={shown}
      type="number"
      step={step}
      onCommit={(t) => {
        const n = Number(t)
        if (t.trim() !== '' && Number.isFinite(n)) onCommit(n)
        return true
      }}
    />
  )
}

/** Text field that commits on Enter or blur, and follows outside changes while not focused. */
function Field({
  label,
  value,
  onCommit,
  type = 'text',
  step,
  width = '4.6rem',
}: {
  label: string
  value: string
  onCommit: (v: string) => boolean | void
  type?: string
  step?: number
  width?: string
}) {
  const [text, setText] = useState(value)
  const [focused, setFocused] = useState(false)
  useEffect(() => {
    if (!focused) setText(value)
  }, [value, focused])
  const commit = () => {
    if (text !== value && onCommit(text) === false) setText(value)
  }
  return (
    <label className="flex items-center gap-1">
      {label}
      <input
        className="field"
        style={{ width }}
        type={type}
        step={step}
        value={text}
        onFocus={() => setFocused(true)}
        onBlur={() => {
          setFocused(false)
          commit()
        }}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
          if (e.key === 'Escape') {
            setText(value)
            ;(e.target as HTMLInputElement).blur()
          }
        }}
      />
    </label>
  )
}
