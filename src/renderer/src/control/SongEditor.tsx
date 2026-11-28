import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { slidesOf } from '../../../shared/slides'
import { colorCss, type Item, type ShowState } from '../../../shared/types'
import { useDialogFocus } from '../common/useDialogFocus'
import { SlideCard } from './ItemView'

/*
 * Type (or paste) a new song into the song database, or change one that's there.
 *  - [Verse 1], [Chorus]… heading lines make sections (the buttons insert them at the cursor);
 *  - a blank line inside a section starts a new slide;
 *  - the slides are previewed on the right as you type.
 * Ctrl+S saves, Esc closes (twice if there are unsaved changes).
 */

const SECTIONS = ['Verse', 'Chorus', 'Pre-Chorus', 'Bridge', 'Tag', 'Ending']

/** "Verse" → "Verse 3" when the song already has verses 1 and 2; other sections stay unnumbered. */
function nextSectionName(text: string, kind: string): string {
  if (kind !== 'Verse') return kind
  const nums = [...text.matchAll(/^\s*\[Verse\s*(\d+)\]\s*$/gim)].map((m) => Number(m[1]))
  return `Verse ${nums.length ? Math.max(...nums) + 1 : 1}`
}

export interface SongEditorResult {
  id: string
  title: string
  goLive: boolean
}

export function SongEditor({
  state,
  song,
  onClose,
  onSaved,
  onDeleted
}: {
  state: ShowState
  /** The song to change, or null for a new one. */
  song: Item | null
  onClose: () => void
  onSaved: (r: SongEditorResult) => void
  onDeleted: (id: string) => void
}): React.JSX.Element {
  const [title, setTitle] = useState(song?.title ?? '')
  const [text, setText] = useState(song?.text ?? '')
  const [footer, setFooter] = useState(song?.footer ?? '')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [confirmClose, setConfirmClose] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const lyrics = useRef<HTMLTextAreaElement>(null)
  const titleBox = useRef<HTMLInputElement>(null)
  useDialogFocus(box)
  // Start typing straight away: the title for a new song, the words for one being changed.
  useEffect(() => (song ? lyrics.current : titleBox.current)?.focus(), []) // eslint-disable-line react-hooks/exhaustive-deps

  const dirty = title !== (song?.title ?? '') || text !== (song?.text ?? '') || footer !== (song?.footer ?? '')

  const save = async (goLive: boolean): Promise<void> => {
    if (busy) return
    setBusy(true)
    const r = await window.stage.songSave({ id: song?.id, title, text, footer })
    setBusy(false)
    if ('error' in r) setMessage(r.error)
    else onSaved({ id: r.id, title: title.trim(), goLive })
  }

  // While the editor is open its keys win, so typing and arrows never move the live slides or start a
  // song search behind it. Tab is left alone for the dialog's focus trap.
  const latest = useRef({ save, dirty, confirmClose, onClose })
  latest.current = { save, dirty, confirmClose, onClose }
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Tab') return
      e.stopPropagation()
      const l = latest.current
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault()
        void l.save(false)
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'o') {
        e.preventDefault()
      } else if (e.key === 'Escape') {
        e.preventDefault()
        if (!l.dirty || l.confirmClose) l.onClose()
        else {
          setConfirmClose(true)
          setMessage('You have unsaved changes. Press Esc again to close without saving.')
        }
      } else if (/^F\d+$/.test(e.key)) {
        e.preventDefault()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])

  const edit = (setter: (v: string) => void, v: string): void => {
    setter(v)
    setConfirmClose(false)
    if (message) setMessage('')
  }

  /** Put a [Section] heading at the cursor, on its own line with a blank line before it. */
  const insertSection = (kind: string): void => {
    const ta = lyrics.current
    const start = ta?.selectionStart ?? text.length
    const end = ta?.selectionEnd ?? text.length
    const before = text.slice(0, start).replace(/[ \t]+$/, '')
    const after = text.slice(end)
    const gap = before === '' ? '' : before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n'
    const heading = `[${nextSectionName(text, kind)}]\n`
    const next = before + gap + heading + (after.startsWith('\n') ? after.slice(1) : after)
    edit(setText, next)
    caretAfterRender.current = (before + gap + heading).length
  }

  // After a section heading goes in, put the cursor on the line under it, ready to type the words.
  const caretAfterRender = useRef<number | null>(null)
  useLayoutEffect(() => {
    const caret = caretAfterRender.current
    if (caret === null) return
    caretAfterRender.current = null
    lyrics.current?.focus()
    lyrics.current?.setSelectionRange(caret, caret)
  }, [text])

  const slides = slidesOf({ id: 'draft', kind: 'song', title, text, footer, arrangement: '' })
  const bg = state.background
  const cardStyle = bg.kind === 'color' ? { background: colorCss(bg) } : { background: '#101820' }

  return (
    <div className="media-preview" onClick={(e) => e.target === e.currentTarget && !dirty && onClose()}>
      <div className="mp-box song-editor" ref={box} role="dialog" aria-modal="true" aria-labelledby="se-head" tabIndex={-1}>
        <div className="mp-head">
          <b id="se-head">{song ? 'Edit song' : 'New song'}</b>
          <span className="muted">Saved in the song database, so it can be searched in the Songs tab and the Library.</span>
          <div className="spacer" />
          <button onClick={onClose} title="Close (Esc)" aria-label="Close">
            ✕
          </button>
        </div>

        <div className="se-body">
          <div className="se-form">
            <label>
              Title
              <input ref={titleBox} value={title}placeholder="e.g. Amazing Grace, or PTH12 Monkamfo…" onChange={(e) => edit(setTitle, e.target.value)} />
            </label>
            <label>
              Credits <span className="muted">(optional: writer, copyright, CCLI number — shown in the footer)</span>
              <input value={footer} placeholder="e.g. John Newton · Public domain" onChange={(e) => edit(setFooter, e.target.value)} />
            </label>
            <div className="se-sections">
              <span className="muted">Add a section:</span>
              {SECTIONS.map((s) => (
                <button
                  key={s}
                  // Keep the cursor where it is in the words, so the heading goes in at that spot.
                  onMouseDown={(e) => document.activeElement === lyrics.current && e.preventDefault()}
                  onClick={() => insertSection(s)}
title={`Put a [${nextSectionName(text, s)}] heading at the cursor`}>
                  + {s}
                </button>
              ))}
            </div>
            <label className="se-lyrics">
              Words
              <textarea
                ref={lyrics}
                value={text}
                spellCheck={false}
                placeholder={'[Verse 1]\nAmazing grace, how sweet the sound\nThat saved a wretch like me\n\n[Chorus]\n…\n\nA blank line starts a new slide.'}
                onChange={(e) => edit(setText, e.target.value)}
              />
            </label>
            <p className="hint">
              Heading lines like <code>[Verse 1]</code> or <code>[Chorus]</code> start a section; a blank line starts a new slide. Paste a whole song
              and tidy it here.
            </p>
          </div>

          <section className="se-preview" aria-label="Slide preview">
            <div className="muted">
              {slides.length} slide{slides.length === 1 ? '' : 's'}
            </div>
            <div className="bible-slides">
              {slides.length === 0 && <div className="muted">The slides appear here as you type.</div>}
              {slides.map((s, i) => (
                <SlideCard key={i} slide={s} index={i} live={false} style={cardStyle} color={state.theme.color} onClick={() => undefined} />
              ))}
            </div>
          </section>
        </div>

        <div className="mp-actions">
          {song &&
            (confirmDelete ? (
              <>
                <span className="se-warn">Delete “{song.title}” from the song database?</span>
                <button
                  className="danger"
                  onClick={() =>
                    void window.stage.songDelete(song.id).then((ok) => (ok ? onDeleted(song.id) : setMessage('That song is no longer in the database.')))
                  }
                >
                  Delete
                </button>
                <button onClick={() => setConfirmDelete(false)}>Keep it</button>
              </>
            ) : (
              <button className="link" onClick={() => setConfirmDelete(true)} title="Remove this song from the song database">
                Delete song…
              </button>
            ))}
          {message && (
            <span className="se-message" role="status">
              {message}
            </span>
          )}
          <div className="spacer" />
          <button onClick={onClose}>Cancel</button>
          <button disabled={busy} onClick={() => void save(true)} title="Save, then put the song on screen">
            Save &amp; go live
          </button>
          <button className="primary" disabled={busy} onClick={() => void save(false)}>
            Save <span className="key">Ctrl+S</span>
          </button>
        </div>
      </div>
    </div>
  )
}
