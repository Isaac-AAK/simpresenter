import { useEffect, useRef, useState } from 'react'
import { colorCss, mediaUrl, type Item, type ItemPatch, type ShowState, type Slide } from '../../../shared/types'
import { sectionCode, slidesOf, songSections } from '../../../shared/slides'
import { dispatch } from '../common/show'
import { openPresenter } from './PresenterView'

const SECTION_COLORS = ['#4f8cff', '#e5484d', '#30a46c', '#f5a524', '#8e4ec6', '#12a594', '#d6409f']
const colorFor = (label: string | undefined): string | undefined => {
  if (!label) return undefined
  const base = label.replace(/\s*\d+$/, '').toLowerCase()
  let h = 0
  for (const ch of base) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return SECTION_COLORS[h % SECTION_COLORS.length]
}

/** One slide as a clickable card: text (or picture) on the background colour, number and section underneath. */
export function SlideCard({
  slide,
  index,
  live,
  style,
  color,
  disabled,
  onClick
}: {
  slide: Slide
  index: number
  live: boolean
  style: React.CSSProperties
  color: string
  disabled?: boolean
  onClick: () => void
}): React.JSX.Element {
  return (
    <button className={`slide-card ${live ? 'live' : ''}`} disabled={disabled} onClick={onClick}>
      <div className="slide-thumb" style={slide.image ? { background: '#000' } : style}>
        {slide.image ? <img src={mediaUrl(slide.image)} alt="" /> : <span style={{ color }}>{slide.text}</span>}
      </div>
      <div className="slide-label" style={slide.label ? { boxShadow: `inset 3px 0 0 ${colorFor(slide.label)}` } : undefined}>
        <span>
          {index + 1}
          {slide.label ? ` · ${slide.label}` : ''}
        </span>
        {live && <span className="live-dot">LIVE</span>}
      </div>
    </button>
  )
}

interface Props {
  state: ShowState
  item: Item
  /** Editing a library item: changes go to the library, slides can't go live from here. */
  library?: boolean
  /** A song from the song database: read-only preview; add it to the service (or library) to use or edit it. */
  external?: boolean
}

/** Center pane: an item's slides as a grid (click to go live) plus its editor. */
export function ItemView({ state, item, library = false, external = false }: Props): React.JSX.Element {
  const kind = item.kind ?? 'text'
  const [editing, setEditing] = useState(!external && kind !== 'images' && item.text.trim() === '')
  const [draft, setDraft] = useState({ title: item.title, text: item.text, footer: item.footer ?? '', arrangement: item.arrangement ?? '' })
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const latest = useRef(draft)
  latest.current = draft

  // Save edits shortly after typing stops (and immediately when leaving this item).
  const save = (): void => {
    if (saveTimer.current) clearTimeout(saveTimer.current)
    saveTimer.current = null
    if (external) return
    const patch: ItemPatch = latest.current
    dispatch(library ? { type: 'updateLibraryItem', id: item.id, patch } : { type: 'updateItem', id: item.id, patch })
  }
  const change = (fields: Partial<typeof draft>): void => {
    setDraft((d) => ({ ...d, ...fields }))
    if (saveTimer.current) clearTimeout(saveTimer.current)
    saveTimer.current = setTimeout(save, 300)
  }
  useEffect(
    () => () => {
      if (saveTimer.current) save()
    },
    [] // eslint-disable-line react-hooks/exhaustive-deps
  )

  const slides = slidesOf({ ...item, ...draft })
  const live = !library && state.live.itemId === item.id
  const bg = state.background
  const cardStyle = bg.kind === 'image' ? { backgroundImage: `url("${mediaUrl(bg.mediaId)}")` } : bg.kind === 'color' ? { background: colorCss(bg) } : { background: '#101820' }
  const sections = kind === 'song' ? songSections(draft.text).filter((s) => s.name) : []

  return (
    <div className="item-view">
      <div className="item-head">
        <input
          className="title-input"
          value={draft.title}
          placeholder="Title"
          readOnly={external}
          onChange={(e) => change({ title: e.target.value })}
        />
        {external && (
          <button
            className="primary"
            onClick={() => dispatch({ type: 'addItem', item: { title: item.title, text: item.text, kind: item.kind, footer: item.footer, arrangement: item.arrangement } })}
          >
            + Add to service
          </button>
        )}
        {!external && kind !== 'images' && (
          <button
            className={editing ? 'primary' : ''}
            onClick={() => {
              if (editing) save()
              setEditing(!editing)
            }}
          >
            {editing ? 'Done editing' : 'Edit text'}
          </button>
        )}
        {!external && !library && (
          <button
            className={kind === 'images' ? 'primary' : ''}
            title="Presenter view: what's on screen, the next slide, speaker notes and a running time, with big Previous / Next buttons"
            onClick={() => openPresenter(item.id)}
          >
            🎤 Presenter view
          </button>
        )}
        {external ? null : library ? (
          <button onClick={() => dispatch({ type: 'addFromLibrary', id: item.id })}>+ Add to service</button>
        ) : (
          <button title="Keep a copy in the Library for future services" onClick={() => dispatch({ type: 'saveToLibrary', id: item.id })}>
            Save to library
          </button>
        )}
      </div>

      {external && <p className="hint">From your song database. Add it to the service to put it live; edit it there and use “Save to library” to keep your changes.</p>}

      {!external && (kind === 'song' || kind === 'scripture' || editing) && kind !== 'images' && (
        <div className="item-fields">
          {kind === 'song' && (
            <label>
              Arrangement
              <input
                value={draft.arrangement}
                placeholder={sections.length ? sections.map((s) => sectionCode(s.name!)).join(' ') : 'e.g. V1 C V2 C B C'}
                onChange={(e) => change({ arrangement: e.target.value })}
              />
            </label>
          )}
          <label>
            {kind === 'scripture' ? 'Reference line' : kind === 'song' ? 'Credits line (author, CCLI #)' : 'Footer line'}
            <input value={draft.footer} placeholder="Shown small under each slide (optional)" onChange={(e) => change({ footer: e.target.value })} />
          </label>
          {kind === 'song' && sections.length > 0 && (
            <div className="hint">
              Sections:{' '}
              {sections.map((s) => (
                <span key={s.name} className="section-chip" style={{ background: colorFor(s.name) }}>
                  {sectionCode(s.name!)} = {s.name}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {editing && kind !== 'images' && (
        <div className="editor">
          <textarea
            autoFocus
            value={draft.text}
            placeholder={kind === 'song' ? '[Verse 1]\nFirst line\nSecond line\n\n[Chorus]\n…' : 'Type or paste text here.\n\nLeave a blank line between slides.'}
            onChange={(e) => change({ text: e.target.value })}
          />
          <p className="hint">
            Blank line = new slide{kind === 'song' ? ' · [Verse 1], [Chorus], [Bridge] start sections' : ''} · {slides.length} slide{slides.length === 1 ? '' : 's'}
          </p>
        </div>
      )}

      <div className="slide-grid">
        {slides.map((s, i) => (
          <SlideCard
            key={i}
            slide={s}
            index={i}
            live={live && state.live.slideIndex === i}
            style={cardStyle}
            color={state.theme.color}
            disabled={library}
            onClick={() => dispatch({ type: 'goLive', itemId: item.id, slideIndex: i })}
          />
        ))}
      </div>
    </div>
  )
}
