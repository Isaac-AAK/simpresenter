import type { Item, LowerThird, OutputMode, ShowState } from '../../../shared/types'
import { currentSlide } from '../../../shared/slides'
import { dispatch } from '../common/show'
import { OutputFrame } from '../common/OutputFrame'
import { LowerThirdView } from '../outputs/LowerThirdView'

const SAMPLE: Item = {
  id: 'lower-third-sample',
  title: 'John 3:16 (KJV)',
  kind: 'scripture',
  footer: 'John 3:16 (KJV)',
  text: '¹⁶For God so loved the world, that he gave his only begotten Son, that whosoever believeth in him should not perish, but have everlasting life.'
}

/** Show the real live slide if it would appear; otherwise a sample verse, so the style can be set up any time. */
function previewState(state: ShowState): { state: ShowState; sample: boolean } {
  const ref = currentSlide(state)
  const lt = state.lowerThird
  const live = !state.textCleared && ref && !ref.slide.image && ref.slide.text && (lt.content === 'all' || ref.item.kind === 'scripture')
  if (live) return { state: { ...state, lowerThird: { ...lt, visible: true } }, sample: false }
  return {
    state: { ...state, items: [SAMPLE], live: { itemId: SAMPLE.id, slideIndex: 0 }, textCleared: false, lowerThird: { ...lt, visible: true } },
    sample: true
  }
}

const modeValue = (m: OutputMode): string => (m.kind === 'display' ? `display:${m.displayId}` : m.kind)

/** Quick on/off for the lower third, used in the Bible tab and here. */
export function LowerThirdToggle({ state }: { state: ShowState }): React.JSX.Element {
  const on = state.lowerThird.visible
  const sending = state.ndi.send.lower || state.outputs.lower.kind !== 'off'
  return (
    <button
      className={on ? 'primary' : ''}
      title={sending ? 'Show or hide the livestream lower third' : 'The lower third isn’t being sent anywhere yet – set it up in Settings'}
      onClick={() => dispatch({ type: 'lowerThird', patch: { visible: !on } })}
    >
      Lower third: {on ? 'On' : 'Off'}
      {!sending && ' (not sent)'}
    </button>
  )
}

export function LowerThirdPanel({ state }: { state: ShowState }): React.JSX.Element {
  const lt = state.lowerThird
  const set = (patch: Partial<LowerThird>): void => dispatch({ type: 'lowerThird', patch })
  const preview = previewState(state)
  const ndiReady = state.ndiStatus === 'ready'

  return (
    <section className="settings-card">
      <div className="block-head">
        <h2>Livestream lower third</h2>
        <LowerThirdToggle state={state} />
      </div>
      <p className="hint">
        Shows the live scripture as a bar along the bottom of a transparent picture, for putting over your camera shot in vMix, OBS or an ATEM.
        It follows whatever is live, so the projector keeps its own full-screen look.
      </p>

      <div className="lt-preview checker">
        <OutputFrame>
          <LowerThirdView state={preview.state} />
        </OutputFrame>
        {preview.sample && <span className="lt-sample">Sample – shows the live verse when scripture is live</span>}
      </div>

      <h3>Send to</h3>
      <label className="check-row">
        <input
          type="checkbox"
          disabled={!ndiReady}
          checked={state.ndi.send.lower}
          onChange={(e) => dispatch({ type: 'ndiSettings', patch: { send: { ...state.ndi.send, lower: e.target.checked } } })}
        />
        NDI source <b>“SimPresenter - Lower Third”</b> with transparency (key + fill)
        {!ndiReady && <span className="warn-text"> – {state.ndiStatus || 'NDI starting…'}</span>}
      </label>
      <label className="inline">
        Screen / window
        <select
          value={modeValue(state.outputs.lower)}
          onChange={(e) => {
            const v = e.target.value
            const mode: OutputMode = v.startsWith('display:') ? { kind: 'display', displayId: Number(v.slice(8)) } : v === 'window' ? { kind: 'window' } : { kind: 'off' }
            dispatch({ type: 'setOutput', output: 'lower', mode })
          }}
        >
          <option value="off">Off</option>
          <option value="window">Window</option>
          {state.displays.map((d, i) => (
            <option key={d.id} value={`display:${d.id}`}>
              Screen {i + 1}: {d.label} ({d.width}×{d.height})
            </option>
          ))}
        </select>
      </label>
      {state.lan.enabled && state.lanUrls[0] && (
        <p className="hint">
          OBS browser source (1920×1080): <code>{state.lanUrls[0]}/lower</code>
        </p>
      )}

      <h3>Content</h3>
      <div className="row settings-row">
        <label className="inline">
          Show
          <select value={lt.content} onChange={(e) => set({ content: e.target.value as LowerThird['content'] })}>
            <option value="scripture">Scripture only</option>
            <option value="all">Any slide with text (songs too)</option>
          </select>
        </label>
        <label className="inline">
          <input type="checkbox" checked={lt.showReference} onChange={(e) => set({ showReference: e.target.checked })} />
          Reference line
        </label>
        <label className="inline">
          Text
          <select value={lt.align} onChange={(e) => set({ align: e.target.value as LowerThird['align'] })}>
            <option value="left">Left</option>
            <option value="center">Centered</option>
          </select>
        </label>
      </div>

      <h3>Look</h3>
      <div className="lt-grid">
        <label>
          Bar
          <select value={lt.barStyle} onChange={(e) => set({ barStyle: e.target.value as LowerThird['barStyle'] })}>
            <option value="solid">Solid colour</option>
            <option value="gradient">Gradient</option>
            <option value="none">No bar (text only)</option>
          </select>
        </label>
        {lt.barStyle !== 'none' && (
          <label>
            {lt.barStyle === 'gradient' ? 'From colour' : 'Bar colour'}
            <input type="color" value={lt.barColor} onChange={(e) => set({ barColor: e.target.value })} />
          </label>
        )}
        {lt.barStyle === 'gradient' && (
          <>
            <label>
              Direction
              <select
                value={String(lt.barAngle)}
                onChange={(e) => set({ barAngle: e.target.value === 'fade' ? 'fade' : Number(e.target.value) })}
              >
                <option value="90">→ Left to right</option>
                <option value="180">↓ Top to bottom</option>
                <option value="135">↘ Diagonal</option>
                <option value="fade">Fade out to the right</option>
              </select>
            </label>
            {lt.barAngle !== 'fade' && (
              <label>
                To colour
                <input type="color" value={lt.barColor2} onChange={(e) => set({ barColor2: e.target.value })} />
              </label>
            )}
          </>
        )}
        <label>
          {lt.barStyle === 'none' ? 'Reference colour' : 'Accent'}
          <input type="color" value={lt.accentColor} onChange={(e) => set({ accentColor: e.target.value })} />
        </label>
        <label>
          Text colour
          <input type="color" value={lt.textColor} onChange={(e) => set({ textColor: e.target.value })} />
        </label>
        <label>
          Font
          <select value={lt.fontFamily} onChange={(e) => set({ fontFamily: e.target.value })}>
            <option value="Segoe UI, Arial, sans-serif">Segoe UI</option>
            <option value="Arial, sans-serif">Arial</option>
            <option value="Georgia, serif">Georgia</option>
            <option value="'Times New Roman', serif">Times New Roman</option>
          </select>
        </label>
        {lt.barStyle !== 'none' && (
          <label>
            Bar see-through <span>{Math.round((1 - lt.barOpacity) * 100)}%</span>
            <input type="range" min={0} max={100} value={Math.round(lt.barOpacity * 100)} onChange={(e) => set({ barOpacity: Number(e.target.value) / 100 })} />
          </label>
        )}
        <label>
          Text size <span>{lt.fontSize}px</span>
          <input type="range" min={24} max={80} value={lt.fontSize} onChange={(e) => set({ fontSize: Number(e.target.value) })} />
        </label>
        <label>
          Bar height <span>{lt.height}px</span>
          <input type="range" min={100} max={360} value={lt.height} onChange={(e) => set({ height: Number(e.target.value) })} />
        </label>
        <label>
          Bar width <span>{lt.width}px</span>
          <input type="range" min={800} max={1920} step={10} value={lt.width} onChange={(e) => set({ width: Number(e.target.value) })} />
        </label>
        <label>
          From bottom <span>{lt.bottom}px</span>
          <input type="range" min={0} max={400} value={lt.bottom} onChange={(e) => set({ bottom: Number(e.target.value) })} />
        </label>
      </div>
    </section>
  )
}
