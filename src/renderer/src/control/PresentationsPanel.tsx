import { useState } from 'react'
import type { Item, ShowState } from '../../../shared/types'
import { slidesOf } from '../../../shared/slides'
import { dispatch } from '../common/show'
import { SlideCard } from './ItemView'
import { openPresenter } from './PresenterView'

/*
 * Presentations tab: imported PowerPoint / PDF slideshows. Importing keeps them here (in the Library) without
 * touching the service; a presentation joins the service only when one of its slides is put on screen.
 * Import with the button or by dropping files from Explorer; click a slide to show it; open the presenter view.
 */

const PRESENTATION_FILE = /\.(pptx?|pptm|ppsx?|ppsm|potx?|potm|odp|pdf)$/i

type Pick = { where: 'service' | 'library'; id: string }

export function PresentationsPanel({ state, notify }: { state: ShowState; notify: (m: string | null) => void }): React.JSX.Element {
  const presentations = state.library.filter((i) => i.kind === 'images')
  // Picture slideshows (and presentations from older versions) that are only in the service.
  const others = state.items.filter((i) => i.kind === 'images' && !(i.sourceId && presentations.some((p) => p.id === i.sourceId)))
  const [pick, setPick] = useState<Pick | null>(null)
  const [busy, setBusy] = useState(false)
  const [over, setOver] = useState(false)

  const liveItem = state.items.find((i) => i.id === state.live.itemId)
  const copyOf = (lib: Item): Item | undefined => state.items.find((i) => i.sourceId === lib.id)

  // The chosen one; otherwise the one on screen; otherwise the first.
  const valid = (p: Pick | null): p is Pick => !!p && (p.where === 'library' ? presentations : others).some((i) => i.id === p.id)
  const fromLive: Pick | null = liveItem?.sourceId
    ? { where: 'library', id: liveItem.sourceId }
    : liveItem && others.includes(liveItem)
      ? { where: 'service', id: liveItem.id }
      : null
  const firstPick: Pick | null = presentations[0] ? { where: 'library', id: presentations[0].id } : others[0] ? { where: 'service', id: others[0].id } : null
  const selected = valid(pick) ? pick : valid(fromLive) ? fromLive : firstPick
  const item = selected ? (selected.where === 'library' ? presentations : others).find((i) => i.id === selected.id) : undefined
  // The service copy that's actually shown (Library presentations get one once they go on screen).
  const shown = item && selected?.where === 'library' ? copyOf(item) : item

  const run = async (p: Promise<string | null>, done: string): Promise<void> => {
    setBusy(true)
    notify('Importing… PowerPoint files take a few seconds each.')
    try {
      notify((await p) ?? done)
    } finally {
      setBusy(false)
    }
  }
  const imported = 'Imported. Click a slide to put it on screen – it joins the service then.'

  const show = (slideIndex: number): void => {
    if (!item) return
    if (selected?.where === 'library') dispatch({ type: 'showPresentation', libraryId: item.id, slideIndex })
    else dispatch({ type: 'goLive', itemId: item.id, slideIndex })
  }

  const row = (it: Item, where: Pick['where']): React.JSX.Element => {
    const count = slidesOf(it).length
    const notes = it.notes?.filter((n) => n).length ?? 0
    const copy = where === 'library' ? copyOf(it) : it
    const live = !!copy && state.live.itemId === copy.id
    const active = selected?.where === where && selected.id === it.id
    return (
      <li key={`${where}-${it.id}`} className={`${active ? 'selected' : ''} ${live ? 'live' : ''}`} onClick={() => setPick({ where, id: it.id })}>
        <div className="item-title">{it.title}</div>
        <div className="item-meta">
          {live ? <span className="live-dot">LIVE</span> : copy && where === 'library' ? <span className="pres-in">in service</span> : null} {count} slide
          {count === 1 ? '' : 's'}
          {notes > 0 && ` · ✎ notes on ${notes}`}
        </div>
      </li>
    )
  }

  return (
    <div
      className={`presentations ${over ? 'drop-over' : ''}`}
      onDragOver={(e) => {
        if (!Array.from(e.dataTransfer.types).includes('Files')) return
        e.preventDefault()
        e.dataTransfer.dropEffect = 'copy'
        setOver(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false)
      }}
      onDrop={(e) => {
        if (!Array.from(e.dataTransfer.types).includes('Files')) return
        e.preventDefault()
        setOver(false)
        const good = Array.from(e.dataTransfer.files).filter((f) => PRESENTATION_FILE.test(f.name))
        if (good.length === 0) {
          notify('Drop PowerPoint (.pptx, .ppt, .pps…), OpenDocument (.odp) or PDF files here.')
          return
        }
        void run(window.stage.importPresentationFiles(good), imported)
      }}
    >
      <aside className="pres-list">
        <div className="pres-actions">
          <button className="primary" disabled={busy} onClick={() => void run(window.stage.importSlides('powerpoint'), imported)}>
            {busy ? 'Importing…' : '+ Import PowerPoint / PDF…'}
          </button>
          <p className="hint">Or drop presentation files anywhere on this tab. They join the service only when you put a slide on screen.</p>
        </div>

        <h3>Presentations</h3>
        <ol className="pres-items">
          {presentations.length === 0 ? <li className="empty-li">None imported yet.</li> : presentations.map((it) => row(it, 'library'))}
        </ol>

        {others.length > 0 && (
          <>
            <h3>Other slideshows in this service</h3>
            <ol className="pres-items">{others.map((it) => row(it, 'service'))}</ol>
          </>
        )}
      </aside>

      <section className="pres-main">
        {!item ? (
          <div className="empty-note">
            Import a PowerPoint or PDF to get started. Speaker notes come along from PowerPoint, for the presenter view and the stage display.
          </div>
        ) : (
          <>
            <div className="item-head">
              <h2 className="pres-title" title={item.title}>
                {item.title}
              </h2>
              <button
                className="primary"
                onClick={() => openPresenter(shown?.id ?? item.id)}
                title="Current and next slide, speaker notes, timer, big Previous / Next"
              >
                🎤 Presenter view
              </button>
              <button onClick={() => show(0)} title="Put the first slide on screen">
                ▶ Start
              </button>
              {shown && (
                <button
                  className="link"
                  title="Take it out of this service"
                  onClick={() => {
                    dispatch({ type: 'deleteItem', id: shown.id })
                    if (selected?.where === 'service') setPick(null)
                  }}
                >
                  Remove from service
                </button>
              )}
              {selected?.where === 'library' && (
                <button
                  className="link"
                  title="Delete this presentation (a copy already in the service stays)"
                  onClick={() => {
                    dispatch({ type: 'deleteLibraryItem', id: item.id })
                    setPick(null)
                  }}
                >
                  Delete
                </button>
              )}
            </div>
            <p className="hint">{shown ? 'In this service.' : 'Not in the service yet: click a slide to put it on screen and add it.'}</p>
            <div className="slide-grid">
              {slidesOf(item).map((s, i) => (
                <div key={i} className="pres-slide" title={s.notes || undefined}>
                  <SlideCard
                    slide={s}
                    index={i}
                    live={!!shown && state.live.itemId === shown.id && state.live.slideIndex === i && !state.textCleared}
                    style={{ background: '#000' }}
                    color="#fff"
                    onClick={() => show(i)}
                  />
                  {s.notes && <div className="pres-note">✎ {s.notes}</div>}
                </div>
              ))}
            </div>
          </>
        )}
      </section>
      {over && <div className="pres-drop">Drop to import presentations</div>}
    </div>
  )
}
