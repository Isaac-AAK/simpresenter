import { useEffect, useRef, useState } from 'react'
import { slidesOf } from '../../../shared/slides'
import { colorCss, type Item, type ShowState, type SongHit } from '../../../shared/types'
import { dispatch } from '../common/show'
import { SlideCard } from './ItemView'
import { SongEditor, type SongEditorResult } from './SongEditor'
import { useTypeToSearch } from './useTypeToSearch'

/*
 * Songs, like EasyWorship's Songs tab:
 *  - type a key such as "PTH12", "peh 5", "PH" (whole hymnal) or words from the title/lyrics;
 *  - ↑/↓ pick a song, Enter (or double-click) puts it live, click a slide to put that slide live;
 *  - after going live, the arrow keys / Space / clicker move through the song's slides,
 *    and typing a letter or number anywhere starts a new search;
 *  - going live reuses one song item, so the service doesn't fill up; "+ Service" adds a planned song.
 */

const remember = (key: string, value?: string): string | null => {
  try {
    if (value !== undefined) localStorage.setItem(key, value)
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

/** "PTH12 Monkamfo…" → the title without its hymnal key (shown separately). */
const titleWithoutCode = (h: SongHit): string => (h.code ? h.title.replace(/^[A-Za-z]{1,5}\s?\d{1,4}\s*/, '') : h.title)

export function SongsPanel({ state, notify }: { state: ShowState; notify: (m: string | null) => void }): React.JSX.Element {
  const [query, setQuery] = useState(() => remember('songs-q') ?? '')
  const [hits, setHits] = useState<SongHit[]>([])
  const [index, setIndex] = useState(0)
  const [song, setSong] = useState<Item | null>(null)
  const [count, setCount] = useState(0)
  const box = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLOListElement>(null)
  const songs = useRef(new Map<string, Item>())
  /** The song editor: null closed, 'new' for a new song, or the song being changed. */
  const [editing, setEditing] = useState<Item | 'new' | null>(null)
  /** A song to pick once the search that's running finds it (after saving). */
  const pickAfterSearch = useRef<string | null>(null)
  /** Bumped when the song database changes, to search (and preview) again. */
  const [version, setVersion] = useState(0)
  useTypeToSearch(box, setQuery)

  useEffect(() => void window.stage.songCount().then(setCount), [])

  // Search as you type (a short pause so fast typing doesn't run a search per key).
  useEffect(() => {
    remember('songs-q', query)
    if (!query.trim()) {
      setHits([])
      return
    }
    let stale = false
    const t = setTimeout(() => {
      void window.stage.songSearch(query).then((r) => {
        if (stale) return
        setHits(r)
        const want = pickAfterSearch.current
        pickAfterSearch.current = null
        setIndex(Math.max(0, want ? r.findIndex((h) => h.id === want) : 0))
      })
    }, 120)
    return () => {
      stale = true
      clearTimeout(t)
    }
  }, [query, version])

  const load = async (id: string): Promise<Item | null> => {
    const cached = songs.current.get(id)
    if (cached) return cached
    const s = await window.stage.songGet(id)
    if (s) songs.current.set(id, s)
    return s
  }

  // Preview whichever song is picked in the list.
  const picked = hits[index]
  useEffect(() => {
    if (!picked) {
      setSong(null)
      return
    }
    let stale = false
    void load(picked.id).then((s) => !stale && setSong(s))
    list.current?.querySelector(`[data-index="${index}"]`)?.scrollIntoView({ block: 'nearest' })
    return () => {
      stale = true
    }
  }, [picked?.id, version]) // eslint-disable-line react-hooks/exhaustive-deps

  const liveItem = state.items.find((i) => i.songLive)
  const songIsLive = !!liveItem && state.live.itemId === liveItem.id && !state.textCleared
  const liveSongId = songIsLive ? liveItem.songId : undefined

  const goLive = async (id: string | undefined = picked?.id, slideIndex = 0): Promise<void> => {
    if (!id) return
    const s = await load(id)
    if (!s) return
    dispatch({ type: 'showSong', item: { title: s.title, text: s.text, footer: s.footer, arrangement: s.arrangement ?? '', songId: s.id }, slideIndex })
    // Hand the keyboard to the live slides: arrows / Space / clicker now move through the song.
    box.current?.blur()
  }

  const addToService = async (id: string | undefined = picked?.id): Promise<void> => {
    if (!id) return
    const s = await load(id)
    if (!s) return
    dispatch({ type: 'addItem', item: { title: s.title, text: s.text, kind: 'song', footer: s.footer, arrangement: s.arrangement ?? '' }, afterLive: true })
    notify(`Added “${s.title}” to the service.`)
  }

  const afterSave = async ({ id, title, goLive: live }: SongEditorResult): Promise<void> => {
    const wasLive = liveSongId === id
    const liveSlide = state.live.slideIndex
    setEditing(null)
    songs.current.delete(id)
    void window.stage.songCount().then(setCount)
    // Show the saved song in the list: search for its title and pick it.
    pickAfterSearch.current = id
    setQuery(title)
    setVersion((v) => v + 1)
    if (live) {
      await goLive(id)
    } else if (wasLive) {
      // Fixing a typo in the song that's on screen: show the corrected words straight away.
      const s = await load(id)
      if (s) {
        const n = slidesOf(s).length
        dispatch({
          type: 'showSong',
          item: { title: s.title, text: s.text, footer: s.footer, arrangement: s.arrangement ?? '', songId: s.id },
          slideIndex: Math.min(liveSlide, Math.max(0, n - 1))
        })
      }
    }
    notify(`Saved “${title}” to the song database.`)
  }

  const afterDelete = (id: string): void => {
    setEditing(null)
    songs.current.delete(id)
    void window.stage.songCount().then(setCount)
    setVersion((v) => v + 1)
    notify('Song deleted from the song database.')
  }

  const onBoxKey = (e: React.KeyboardEvent): void => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      setIndex((i) => Math.min(hits.length - 1, Math.max(0, i + (e.key === 'ArrowDown' ? 1 : -1))))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      void goLive()
    }
  }

  const slides = song ? slidesOf(song) : []
  const previewIsLive = !!song && liveSongId === song.id
  const bg = state.background
  const cardStyle = bg.kind === 'color' ? { background: colorCss(bg) } : { background: '#101820' }

  return (
    <div className="songs-panel">
      <div className="bible-search">
        <input
          ref={box}
          autoFocus
          className="bible-input"
          value={query}
          placeholder="PTH12 · peh 5 · PH (whole hymnal) · or words from the title or lyrics — ↑/↓ to pick, Enter goes live"
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onBoxKey}
        />
        <span className="muted song-count">{count ? `${count.toLocaleString()} songs` : 'No songs yet'}</span>
        <button className="primary" title="Type or paste a new song into the song database" onClick={() => setEditing('new')}>
          + New song
        </button>
        <button
          title="Import songs (and a Twi Bible) from an EasyWorship profile folder"
          onClick={() => {
            notify('Choose your EasyWorship profile folder (the one with “v6.1” and “Resources” inside)…')
            void window.stage.importEasyWorship().then((msg) => {
              notify(msg)
              songs.current.clear()
              void window.stage.songCount().then(setCount)
            })
          }}
        >
          Import EasyWorship…
        </button>
      </div>

      <div className="bible-body">
        <section className="bible-text">
          <div className="bible-text-head">
            <b>{query.trim() ? `${hits.length >= 100 ? '100+' : hits.length} song${hits.length === 1 ? '' : 's'}` : 'Songs'}</b>
            <span className="muted">↑/↓ pick · Enter or double-click to go live · type anywhere to search</span>
          </div>
          {hits.length > 0 ? (
            <ol className="song-list" ref={list}>
              {hits.map((h, i) => (
                <li
                  key={h.id}
                  data-index={i}
                  className={`${i === index ? 'selected' : ''} ${liveSongId === h.id ? 'live' : ''}`}
                  onClick={() => setIndex(i)}
                  onDoubleClick={() => {
                    setIndex(i)
                    void goLive(h.id)
                  }}
                >
                  {h.code && <b className="song-code">{h.code}</b>}
                  <div className="song-text">
                    <div className="song-title">{titleWithoutCode(h)}</div>
                    <div className="muted song-preview">{h.preview}</div>
                  </div>
                  {liveSongId === h.id && <span className="live-text">LIVE</span>}
                </li>
              ))}
            </ol>
          ) : (
            <div className="empty-note">
              {query.trim() && count > 0 ? (
                <>No songs match “{query}”.</>
              ) : (
                <>
                  Type a hymn key like <code>PTH12</code>, <code>peh 5</code> or <code>PH</code> (lists the whole hymnal in order), or words from a title or
                  lyrics. Press <b>Enter</b> to put the top song live.
                </>
              )}
            </div>
          )}
        </section>

        <section className="bible-preview song-preview-pane">
          <div className="bible-preview-head">
            <h2 className="passage-title" title={song?.title}>
              {song?.title ?? 'Preview'}
            </h2>
            {previewIsLive && <span className="live-dot">LIVE</span>}
          </div>
          {song?.footer && <div className="muted song-footer">{song.footer}</div>}
          <div className="bible-slides">
            {slides.length === 0 && <div className="muted">Pick a song to see its slides.</div>}
            {slides.map((s, i) => (
              <SlideCard
                key={i}
                slide={s}
                index={i}
                live={previewIsLive && state.live.slideIndex === i}
                style={cardStyle}
                color={state.theme.color}
                onClick={() => song && void goLive(song.id, i)}
              />
            ))}
          </div>
          <div className="bible-go">
            <button className="go-live" disabled={!song} onClick={() => void goLive(song?.id)}>
              Go live <span className="key">Enter</span>
            </button>
            <button disabled={!song} onClick={() => void addToService(song?.id)} title="Add as its own item in the service, for planned songs">
              + Service
            </button>
            <button disabled={!song} onClick={() => song && setEditing(song)} title="Change the words, title or credits of this song">
              ✎ Edit
            </button>
          </div>
          {songIsLive && (
            <div className="bible-go">
              <button onClick={() => dispatch({ type: 'prev' })} title="Previous slide (← or ↑)">
                ◂ Previous slide
              </button>
              <button onClick={() => dispatch({ type: 'next' })} title="Next slide (→, ↓ or Space)">
                Next slide ▸
              </button>
            </div>
          )}
          {songIsLive && (
            <button className="bible-clear" onClick={() => dispatch({ type: 'clearText' })} title="Take the words off the screen (F1)">
              Clear text <span className="key">F1</span>
            </button>
          )}
        </section>
      </div>

      {editing && (
        <SongEditor
          state={state}
          song={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={(r) => void afterSave(r)}
          onDeleted={afterDelete}
        />
      )}
    </div>
  )
}
