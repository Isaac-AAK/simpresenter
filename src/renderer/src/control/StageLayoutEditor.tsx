import { useEffect, useRef, useState } from 'react'
import { STAGE_BLOCK_NAMES, STAGE_PRESETS } from '../../../shared/stageLayouts'
import type { ShowState, StageBlock, StageBlockType } from '../../../shared/types'
import { dispatch } from '../common/show'
import { OutputFrame } from '../common/OutputFrame'
import { StageView } from '../outputs/StageView'

const snap = (v: number): number => Math.round(v * 200) / 200 // half-percent grid
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))

type Drag = { id: string; mode: 'move' | 'resize'; startX: number; startY: number; orig: StageBlock }

/** Drag-and-drop editor for the stage display layout, over a live preview. */
export function StageLayoutEditor({ state }: { state: ShowState }): React.JSX.Element {
  const [blocks, setBlocks] = useState<StageBlock[]>(state.stageLayout)
  const [selected, setSelected] = useState<string | null>(null)
  const [drag, setDrag] = useState<Drag | null>(null)
  const area = useRef<HTMLDivElement>(null)

  // Follow outside changes (e.g. a preset applied elsewhere) when not mid-drag.
  useEffect(() => {
    if (!drag) setBlocks(state.stageLayout)
  }, [state.stageLayout]) // eslint-disable-line react-hooks/exhaustive-deps

  const commit = (next: StageBlock[]): void => {
    setBlocks(next)
    dispatch({ type: 'setStageLayout', blocks: next })
  }

  useEffect(() => {
    if (!drag) return
    const move = (e: PointerEvent): void => {
      const r = area.current!.getBoundingClientRect()
      const dx = (e.clientX - drag.startX) / r.width
      const dy = (e.clientY - drag.startY) / r.height
      const o = drag.orig
      setBlocks((bs) =>
        bs.map((b) =>
          b.id !== drag.id
            ? b
            : drag.mode === 'move'
              ? { ...b, x: snap(clamp(o.x + dx, 0, 1 - o.w)), y: snap(clamp(o.y + dy, 0, 1 - o.h)) }
              : { ...b, w: snap(clamp(o.w + dx, 0.03, 1 - o.x)), h: snap(clamp(o.h + dy, 0.03, 1 - o.y)) }
        )
      )
    }
    const up = (): void => {
      setDrag(null)
      setBlocks((bs) => {
        dispatch({ type: 'setStageLayout', blocks: bs })
        return bs
      })
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    return () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
    }
  }, [drag])

  const start = (e: React.PointerEvent, b: StageBlock, mode: Drag['mode']): void => {
    e.preventDefault()
    e.stopPropagation()
    setSelected(b.id)
    setDrag({ id: b.id, mode, startX: e.clientX, startY: e.clientY, orig: b })
  }

  const addBlock = (type: StageBlockType): void => {
    const b: StageBlock = { id: `${type}-${Date.now()}`, type, x: 0.35, y: 0.4, w: 0.3, h: 0.2 }
    commit([...blocks, b])
    setSelected(b.id)
  }

  const sel = blocks.find((b) => b.id === selected)
  const previewState = { ...state, stageLayout: blocks }

  return (
    <div className="layout-editor">
      <div className="layout-toolbar">
        <label className="inline">
          Start from
          <select
            value=""
            onChange={(e) => {
              const p = STAGE_PRESETS.find((x) => x.id === e.target.value)
              if (p && confirm(`Replace the current layout with “${p.name}”?`)) commit(p.blocks)
            }}
          >
            <option value="">Preset…</option>
            {STAGE_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <label className="inline">
          Add
          <select
            value=""
            onChange={(e) => {
              if (e.target.value) addBlock(e.target.value as StageBlockType)
            }}
          >
            <option value="">Block…</option>
            {(Object.keys(STAGE_BLOCK_NAMES) as StageBlockType[]).map((t) => (
              <option key={t} value={t}>
                {STAGE_BLOCK_NAMES[t]}
              </option>
            ))}
          </select>
        </label>
        <div className="spacer" />
        {sel && (
          <>
            <span className="muted">
              {STAGE_BLOCK_NAMES[sel.type]} · {Math.round(sel.w * 1920)}×{Math.round(sel.h * 1080)} px
            </span>
            <button
              onClick={() => {
                commit(blocks.filter((b) => b.id !== sel.id))
                setSelected(null)
              }}
            >
              Remove block
            </button>
          </>
        )}
      </div>
      <p className="hint">Drag blocks to move them, drag the corner to resize. Changes show on the stage display straight away.</p>

      <div className="layout-canvas" onPointerDown={() => setSelected(null)}>
        <OutputFrame>
          <StageView state={previewState} />
        </OutputFrame>
        <div className="layout-overlay" ref={area}>
          {blocks.map((b) => (
            <div
              key={b.id}
              className={`layout-box ${b.id === selected ? 'selected' : ''}`}
              style={{ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%` }}
              onPointerDown={(e) => start(e, b, 'move')}
            >
              <span className="layout-name">{STAGE_BLOCK_NAMES[b.type]}</span>
              <span className="layout-handle" onPointerDown={(e) => start(e, b, 'resize')} />
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
