import { useEffect, useRef, useState } from 'react'
import { mediaUrl, type ShowState, type Slide } from '../../../shared/types'
import { currentSlide, slideAfter, slidesOf } from '../../../shared/slides'
import { dispatch } from '../common/show'
import { OutputFrame } from '../common/OutputFrame'
import { useNow } from '../common/useNow'
import { AudienceView } from '../outputs/AudienceView'

/*
 * Presenter view, like PowerPoint's: what the audience sees now, the next slide, the speaker notes,
 * the slide number, a clock and a running time, with big Previous / Next buttons. It covers the control
 * window; the usual keys (→ ← Space, Page Up/Down and presentation clickers, Esc for black) keep working.
 */

export const PRESENTER_OPEN_EVENT = 'simpresenter:presenter'
/** Opens the presenter view on an item (it then follows whatever goes live). */
export function openPresenter(itemId: string): void {
  window.dispatchEvent(new CustomEvent(PRESENTER_OPEN_EVENT, { detail: itemId }))
}

const NOTES_SIZES = [16, 20, 24, 30, 38, 48]

function two(n: number): string {
  return String(n).padStart(2, '0')
}
function duration(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(s / 3600)
  return h > 0 ? `${h}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` : `${two(Math.floor(s / 60))}:${two(s % 60)}`
}

/** A slide drawn simply (picture, or its text on dark), for the "next" box and the strip. */
function SlidePicture({ slide }: { slide: Slide }): React.JSX.Element {
  return slide.image ? <img src={mediaUrl(slide.image)} alt="" /> : <span className="pv-text-slide">{slide.text}</span>
}

export function PresenterView({ state, itemId, onClose }: { state: ShowState; itemId: string; onClose: () => void }): React.JSX.Element {
  const now = useNow(500)
  // Follow the live item; before anything is live, show the item it was opened on.
  const liveRef = state.textCleared ? null : currentSlide(state)
  const item =
    state.items.find((i) => i.id === (state.live.itemId ?? itemId)) ??
    state.items.find((i) => i.id === itemId) ??
    // A presentation from the Presentations tab that isn't in the service yet.
    state.library.find((i) => i.id === itemId)
  const inLibrary = !!item && !state.items.includes(item)
  const slides = item ? slidesOf(item) : []
  const isLive = !!item && state.live.itemId === item.id
  const index = isLive ? state.live.slideIndex : -1
  const current = index >= 0 ? slides[index] : undefined
  // What comes next: after the live slide; before going live, this item's first slide (none if it has no slides).
  const next = isLive
    ? slideAfter(state, liveRef ?? (item && current ? { item, index, slide: current } : null))
    : item && slides[0]
      ? { item, index: 0, slide: slides[0] }
      : null

  // Running time: starts when the view opens; pause and reset like a stopwatch.
  const [started, setStarted] = useState(() => Date.now())
  const [pausedAt, setPausedAt] = useState<number | null>(null)
  const elapsed = (pausedAt ?? now) - started
  const [notesSize, setNotesSize] = useState(2)

  // Keep the current slide's thumbnail in view in the strip.
  const strip = useRef<HTMLDivElement>(null)
  useEffect(() => {
    strip.current?.querySelector('.pv-thumb.live')?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' })
  }, [index, item?.id])

  if (!item) {
    return (
      <div className="presenter">
        <div className="pv-head">
          <b>Presenter view</b>
          <div className="spacer" />
          <button onClick={onClose}>✕ Close</button>
        </div>
        <div className="pv-empty">That item is no longer in the service.</div>
      </div>
    )
  }

  const go = (i: number): void =>
    dispatch(inLibrary ? { type: 'showPresentation', libraryId: item.id, slideIndex: i } : { type: 'goLive', itemId: item.id, slideIndex: i })
  const notes = current?.notes ?? (!isLive ? slides[0]?.notes : undefined)

  return (
    <div className="presenter">
      <div className="pv-head">
        <b className="pv-title" title={item.title}>
          {item.title}
        </b>
        <span className="pv-count">{isLive ? `Slide ${index + 1} of ${slides.length}` : `${slides.length} slides · not live`}</span>
        <div className="spacer" />
        <span className="pv-clock" title="Time of day">
          {new Date(now).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
        </span>
        <span className={`pv-elapsed ${pausedAt ? 'paused' : ''}`} title="Time since the presenter view opened">
          {duration(elapsed)}
        </span>
        <button
          title={pausedAt ? 'Carry on timing' : 'Pause the running time'}
          onClick={() => {
            if (pausedAt) {
              setStarted((s) => s + (Date.now() - pausedAt))
              setPausedAt(null)
            } else setPausedAt(Date.now())
          }}
        >
          {pausedAt ? '▶' : '❚❚'}
        </button>
        <button
          title="Start the running time again from zero"
          onClick={() => {
            setStarted(Date.now())
            setPausedAt(pausedAt ? Date.now() : null)
          }}
        >
          ↺
        </button>
        <button className="pv-close" onClick={onClose} title="Back to the normal control window">
          ✕ Close
        </button>
      </div>

      <div className="pv-body">
        <div className="pv-current">
          <div className="pv-label">
            {state.black ? <span className="warn-text">SCREEN BLACK</span> : state.textCleared ? <span className="warn-text">TEXT CLEARED</span> : 'NOW ON SCREEN'}
          </div>
          <div className="pv-screen">
            <div className="pv-screen-box">
              <OutputFrame>
                <AudienceView state={state} preview />
              </OutputFrame>
            </div>
          </div>
        </div>

        <div className="pv-side">
          <div className="pv-label">
            NEXT{next && next.item.id !== item.id ? ` · ${next.item.title}` : ''}
          </div>
          <div className="pv-next">{next ? <SlidePicture slide={next.slide} /> : <span className="muted">{slides.length === 0 ? 'This item has no slides' : 'End of the service'}</span>}</div>

          <div className="pv-label pv-notes-head">
            NOTES
            <div className="spacer" />
            <button className="link" title="Smaller notes" disabled={notesSize === 0} onClick={() => setNotesSize((s) => s - 1)}>
              A−
            </button>
            <button className="link" title="Bigger notes" disabled={notesSize === NOTES_SIZES.length - 1} onClick={() => setNotesSize((s) => s + 1)}>
              A+
            </button>
          </div>
          <div className="pv-notes" style={{ fontSize: NOTES_SIZES[notesSize] }}>
            {notes ? notes : <span className="muted">{item.kind === 'images' ? 'No notes for this slide.' : 'Speaker notes come from imported PowerPoint files.'}</span>}
          </div>
        </div>
      </div>

      <div className="pv-controls">
        <button className="pv-big" disabled={!isLive && slides.length === 0} onClick={() => (isLive ? dispatch({ type: 'prev' }) : go(0))}>
          ◀ Previous
        </button>
        {!isLive ? (
          <button className="pv-big primary" disabled={slides.length === 0} onClick={() => go(0)}>
            ▶ Start from slide 1
          </button>
        ) : (
          <button className="pv-big primary" onClick={() => dispatch({ type: 'next' })}>
            Next ▶
          </button>
        )}
        <button className={state.black ? 'pv-black on' : 'pv-black'} title="Black the screen (Esc)" onClick={() => dispatch({ type: 'toggleBlack' })}>
          {state.black ? 'Unblack' : 'Black'}
        </button>
      </div>

      <div className="pv-strip" ref={strip}>
        {slides.map((s, i) => (
          <button key={i} className={`pv-thumb ${i === index ? 'live' : ''}`} title={s.notes ? s.notes.slice(0, 200) : undefined} onClick={() => go(i)}>
            <SlidePicture slide={s} />
            <span className="pv-num">
              {i + 1}
              {s.notes ? ' ✎' : ''}
            </span>
          </button>
        ))}
      </div>
    </div>
  )
}
