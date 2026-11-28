import { useEffect, useState } from 'react'
import { colorCss, mediaUrl, type ColorBackground, type ShowState, type Transition } from '../../../shared/types'
import { CameraInfo, listCameras } from '../common/CameraVideo'
import { ErrorBoundary } from '../common/ErrorBoundary'
import { MediaDrop } from './MediaDrop'
import { openMediaPreview } from './MediaPreview'
import { dispatch } from '../common/show'
import { OutputFrame } from '../common/OutputFrame'
import { AudienceView } from '../outputs/AudienceView'
import { StageView } from '../outputs/StageView'
import { Timers } from './Timers'

const SWATCHES = ['#000000', '#101820', '#1b2a49', '#2d1b3d', '#0f3d2e', '#5a1a1a', '#ffffff']

/** Ready-made gradients: dark enough for white text. */
const GRADIENTS: ColorBackground[] = [
  { kind: 'color', color: '#1b2a49', color2: '#000000', angle: 180 },
  { kind: 'color', color: '#2d1b3d', color2: '#0b1a3a', angle: 135 },
  { kind: 'color', color: '#0f3d2e', color2: '#05140f', angle: 180 },
  { kind: 'color', color: '#5a1a1a', color2: '#1a0505', angle: 135 },
  { kind: 'color', color: '#3a2a0a', color2: '#0d0a05', angle: 180 },
  { kind: 'color', color: '#1e4a7a', color2: '#05101f', angle: 'radial' },
  { kind: 'color', color: '#4a1e6a', color2: '#0a0512', angle: 'radial' }
]

const DIRECTIONS: { value: string; label: string }[] = [
  { value: '180', label: '↓ Top to bottom' },
  { value: '0', label: '↑ Bottom to top' },
  { value: '90', label: '→ Left to right' },
  { value: '135', label: '↘ Diagonal' },
  { value: '45', label: '↗ Diagonal' },
  { value: 'radial', label: '◎ From the middle' }
]

const sameColor = (a: ColorBackground, b: ColorBackground): boolean => colorCss(a) === colorCss(b)

/** Plain colours, ready-made gradients, and a custom colour (or two, for a gradient). */
function ColorPicker({ bg }: { bg: ColorBackground | null }): React.JSX.Element {
  const current: ColorBackground = bg ?? { kind: 'color', color: '#000000' }
  const set = (patch: Partial<ColorBackground>): void =>
    dispatch({ type: 'setBackground', background: { ...current, ...patch, kind: 'color' } })
  const gradient = !!current.color2
  return (
    <>
      <div className="swatches">
        {SWATCHES.map((c) => (
          <button
            key={c}
            className={`swatch ${bg && sameColor(bg, { kind: 'color', color: c }) ? 'active' : ''}`}
            style={{ background: c }}
            title={c}
            onClick={() => dispatch({ type: 'setBackground', background: { kind: 'color', color: c } })}
          />
        ))}
      </div>
      <div className="swatches">
        {GRADIENTS.map((g) => (
          <button
            key={colorCss(g)}
            className={`swatch ${bg && sameColor(bg, g) ? 'active' : ''}`}
            style={{ background: colorCss(g) }}
            title={`Gradient ${g.color} → ${g.color2}`}
            onClick={() => dispatch({ type: 'setBackground', background: g })}
          />
        ))}
      </div>
      <div className="color-custom">
        <input type="color" title={gradient ? 'First colour' : 'Custom colour'} value={current.color} onChange={(e) => set({ color: e.target.value })} />
        <label className="inline" title="Blend into a second colour">
          <input
            type="checkbox"
            checked={gradient}
            onChange={(e) => set(e.target.checked ? { color2: '#000000', angle: current.angle ?? 180 } : { color2: undefined, angle: undefined })}
          />
          Gradient
        </label>
        {gradient && (
          <>
            <input type="color" title="Second colour" value={current.color2} onChange={(e) => set({ color2: e.target.value })} />
            <select
              title="Direction"
              value={String(current.angle ?? 180)}
              onChange={(e) => set({ angle: e.target.value === 'radial' ? 'radial' : Number(e.target.value) })}
            >
              {DIRECTIONS.map((d) => (
                <option key={d.value} value={d.value}>
                  {d.label}
                </option>
              ))}
            </select>
          </>
        )}
      </div>
    </>
  )
}

function StageMessage({ state }: { state: ShowState }): React.JSX.Element {
  const [draft, setDraft] = useState('')
  const send = (): void => {
    if (draft.trim()) dispatch({ type: 'setStageMessage', message: draft.trim() })
  }
  return (
    <section className="block">
      <h3>Stage message</h3>
      <div className="row">
        <input value={draft} placeholder="e.g. Wrap up – 2 min" onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && send()} />
        <button className="primary" onClick={send}>
          Show
        </button>
        <button disabled={!state.stageMessage} onClick={() => dispatch({ type: 'setStageMessage', message: '' })}>
          Hide
        </button>
      </div>
      <label className="check-row">
        <input type="checkbox" checked={state.stageMessageFull} onChange={(e) => dispatch({ type: 'setStageMessageFull', full: e.target.checked })} />
        Fill the whole stage screen
      </label>
      <div className="row presets">
        <button title="Add the stage timer's countdown to the message" onClick={() => setDraft((d) => `${d.trimEnd()} {timer}`.trim())}>
          + Countdown
        </button>
        <button onClick={() => setDraft('Wrap up {timer}')}>Wrap up preset</button>
      </div>
      <p className="hint">
        <code>{'{timer}'}</code> shows the live countdown of the timer that's on stage.
      </p>
      {state.stageMessage && <p className="hint">Showing: “{state.stageMessage}”</p>}
    </section>
  )
}

type BgTab = 'colors' | 'images' | 'videos' | 'cameras' | 'ndi'

function Backgrounds({ state }: { state: ShowState }): React.JSX.Element {
  const bg = state.background
  const [tab, setTab] = useState<BgTab>(bg.kind === 'color' ? 'colors' : bg.kind === 'image' ? 'images' : bg.kind === 'video' ? 'videos' : bg.kind === 'camera' ? 'cameras' : 'ndi')
  const [cameras, setCameras] = useState<CameraInfo[] | null>(null)
  useEffect(() => {
    if (tab === 'cameras' && cameras === null) void listCameras().then(setCameras)
  }, [tab, cameras])

  const library = (kind: 'image' | 'video'): React.JSX.Element => {
    const files = state.media.filter((m) => m.kind === kind && !m.hidden)
    return (
      <MediaDrop>
        <button title="Or drop any number of images and videos here from Explorer" onClick={() => void window.stage.importMedia([kind])}>
          + Add {kind === 'image' ? 'images' : 'videos'}
        </button>
        {files.length > 0 && (
          <div className="media-grid">
            {files.map((m) => {
              const active = (bg.kind === 'image' || bg.kind === 'video') && bg.mediaId === m.id
              return (
                <div key={m.id} className={`media-thumb ${active ? 'active' : ''}`} title={m.name}>
                  <button className="media-pick" onClick={() => dispatch({ type: 'setBackground', background: { kind, mediaId: m.id } })}>
                    {kind === 'image' ? <img src={mediaUrl(m.id)} alt="" loading="lazy" /> : <video src={`${mediaUrl(m.id)}#t=0.5`} preload="metadata" muted />}
                  </button>
                  <button
                    className="media-zoom"
                    title="Preview"
                    aria-label={`Preview ${m.name}`}
                    onClick={() => openMediaPreview(m.id)}
                    onKeyDown={(e) => e.key === ' ' && e.stopPropagation()}
                  >
                    ⤢
                  </button>
                  <button className="media-remove" title="Remove from library" onClick={() => dispatch({ type: 'removeMedia', id: m.id })}>
                    ✕
                  </button>
                </div>
              )
            })}
          </div>
        )}
      </MediaDrop>
    )
  }

  return (
    <section className="block">
      <h3>Background</h3>
      <div className="seg">
        {(['colors', 'images', 'videos', 'cameras', 'ndi'] as BgTab[]).map((t) => (
          <button key={t} className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>
            {t === 'ndi' ? 'NDI' : t[0].toUpperCase() + t.slice(1)}
          </button>
        ))}
      </div>

      {tab === 'colors' && <ColorPicker bg={bg.kind === 'color' ? bg : null} />}
      {tab === 'images' && library('image')}
      {tab === 'videos' && library('video')}
      {tab === 'cameras' && (
        <div className="source-list">
          {cameras === null && <span className="muted">Looking for cameras…</span>}
          {cameras?.length === 0 && <span className="muted">No cameras or capture cards found.</span>}
          {cameras?.map((c) => (
            <button
              key={c.deviceId}
              className={bg.kind === 'camera' && bg.deviceId === c.deviceId ? 'active-source' : ''}
              onClick={() => dispatch({ type: 'setBackground', background: { kind: 'camera', deviceId: c.deviceId, label: c.label } })}
            >
              📷 {c.label}
            </button>
          ))}
          <button className="link" onClick={() => void listCameras().then(setCameras)}>
            Refresh
          </button>
        </div>
      )}
      {tab === 'ndi' && (
        <div className="source-list">
          {state.ndiStatus && state.ndiStatus !== 'ready' && <span className="warn-text">{state.ndiStatus}</span>}
          {state.ndiStatus === 'ready' && state.ndiSources.length === 0 && <span className="muted">No NDI sources found yet.</span>}
          {state.ndiSources.map((s) => (
            <button
              key={s}
              className={bg.kind === 'ndi' && bg.source === s ? 'active-source' : ''}
              onClick={() => dispatch({ type: 'setBackground', background: { kind: 'ndi', source: s } })}
            >
              ◉ {s}
            </button>
          ))}
          <button className="link" onClick={() => window.stage.refreshNdiSources()}>
            Refresh
          </button>
        </div>
      )}

      {bg.kind === 'video' && (
        <div className="row bg-transport">
          {state.bgVideo.playback.playing ? (
            <button className="on" onClick={() => dispatch({ type: 'bgVideo', command: 'pause' })}>
              Pause
            </button>
          ) : (
            <button className="primary" onClick={() => dispatch({ type: 'bgVideo', command: 'play' })}>
              Play
            </button>
          )}
          <button onClick={() => dispatch({ type: 'bgVideo', command: 'restart' })}>Restart</button>
          <label className="inline">
            <input type="checkbox" checked={state.bgVideo.loop} onChange={(e) => dispatch({ type: 'bgVideoSettings', patch: { loop: e.target.checked } })} />
            Loop
          </label>
          <label className="inline">
            <input type="checkbox" checked={!state.bgVideo.muted} onChange={(e) => dispatch({ type: 'bgVideoSettings', patch: { muted: !e.target.checked } })} />
            Sound
          </label>
        </div>
      )}
    </section>
  )
}

function ThemeEditor({ state }: { state: ShowState }): React.JSX.Element {
  const t = state.theme
  const set = (theme: Partial<typeof t>): void => dispatch({ type: 'setTheme', theme })
  return (
    <section className="block">
      <div className="block-head">
        <h3>Text style</h3>
        <select
          value=""
          title="Apply a saved look (manage looks in Settings)"
          onChange={(e) => e.target.value && dispatch({ type: 'applyThemePreset', id: e.target.value })}
        >
          <option value="">Apply look…</option>
          {state.themePresets.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </div>
      <div className="theme-grid">
        <label>
          Size <span>{t.fontSize}px</span>
          <input type="range" min={40} max={180} value={t.fontSize} onChange={(e) => set({ fontSize: Number(e.target.value) })} />
        </label>
        <label>
          Margin <span>{t.margin}px</span>
          <input type="range" min={0} max={300} value={t.margin} onChange={(e) => set({ margin: Number(e.target.value) })} />
        </label>
        <label>
          Transition
          <select value={t.transition} onChange={(e) => set({ transition: e.target.value as Transition })}>
            <option value="cut">Cut</option>
            <option value="fade">Fade</option>
            <option value="zoom">Zoom</option>
            <option value="slide">Slide</option>
          </select>
        </label>
        <label>
          Speed <span>{t.transitionMs} ms</span>
          <input type="range" min={0} max={1500} step={50} value={t.transitionMs} onChange={(e) => set({ transitionMs: Number(e.target.value) })} />
        </label>
        <label>
          Align
          <select value={t.align} onChange={(e) => set({ align: e.target.value as typeof t.align })}>
            <option value="left">Left</option>
            <option value="center">Center</option>
            <option value="right">Right</option>
          </select>
        </label>
        <label>
          Position
          <select value={t.valign} onChange={(e) => set({ valign: e.target.value as typeof t.valign })}>
            <option value="top">Top</option>
            <option value="middle">Middle</option>
            <option value="bottom">Bottom (lower third)</option>
          </select>
        </label>
        <label>
          Font
          <select value={t.fontFamily} onChange={(e) => set({ fontFamily: e.target.value })}>
            <option value="Segoe UI, Arial, sans-serif">Segoe UI</option>
            <option value="Arial, sans-serif">Arial</option>
            <option value="Georgia, serif">Georgia</option>
            <option value="'Times New Roman', serif">Times New Roman</option>
            <option value="Impact, sans-serif">Impact</option>
          </select>
        </label>
        <label>
          Footer size <span>{t.footerSize}px</span>
          <input type="range" min={20} max={80} value={t.footerSize} onChange={(e) => set({ footerSize: Number(e.target.value) })} />
        </label>
        <label>
          Colour
          <input type="color" value={t.color} onChange={(e) => set({ color: e.target.value })} />
        </label>
        <div>
          <label className="check">
            <input type="checkbox" checked={t.shadow} onChange={(e) => set({ shadow: e.target.checked })} />
            Shadow
          </label>
          <label className="check">
            <input type="checkbox" checked={t.uppercase} onChange={(e) => set({ uppercase: e.target.checked })} />
            UPPERCASE
          </label>
        </div>
      </div>
    </section>
  )
}

export function SidePanel({ state }: { state: ShowState }): React.JSX.Element {
  return (
    <aside className="side panel">
      <section className="block">
        <h3>Audience</h3>
        <div className="preview">
          <ErrorBoundary>
            <OutputFrame>
              <AudienceView state={state} preview />
            </OutputFrame>
          </ErrorBoundary>
        </div>
      </section>
      <section className="block">
        <h3>Stage</h3>
        <div className="preview">
          <ErrorBoundary>
            <OutputFrame>
              <StageView state={state} />
            </OutputFrame>
          </ErrorBoundary>
        </div>
      </section>
      <ErrorBoundary>
        <Timers state={state} />
      </ErrorBoundary>
      <StageMessage state={state} />
      <Backgrounds state={state} />
      <ThemeEditor state={state} />
    </aside>
  )
}
