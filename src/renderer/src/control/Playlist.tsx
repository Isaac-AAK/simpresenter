import { useEffect, useState } from 'react'
import type { ShowState, SongHit } from '../../../shared/types'
import { slidesOf } from '../../../shared/slides'
import { dispatch } from '../common/show'

interface Props {
  state: ShowState
  selectedId: string | null
  onSelect: (id: string) => void
  onLibrarySelect: (id: string) => void
  libraryId: string | null
  /** A song from the song database (EasyWorship import) was picked to preview. */
  onSongSelect: (id: string) => void
  songId: string | null
  notify: (message: string | null) => void
}

const KIND_ICON: Record<string, string> = { text: '¶', song: '♪', scripture: '✝', images: '▣' }

const base = (s: string | null): string => (s ? s.split(/[\\/]/).pop()!.replace(/\.stageservice$/, '') : 'Unsaved service')

export function Playlist({ state, selectedId, onSelect, onLibrarySelect, libraryId, onSongSelect, songId, notify }: Props): React.JSX.Element {
  const [mode, setMode] = useState<'service' | 'library'>('service')
  const [menu, setMenu] = useState(false)
  const [filter, setFilter] = useState('')
  const [hits, setHits] = useState<SongHit[]>([])
  const [songCount, setSongCount] = useState(0)

  useEffect(() => {
    void window.stage.songCount().then(setSongCount)
  }, [])

  // Search the song database as you type (a short pause so fast typing doesn't run a search per key).
  useEffect(() => {
    if (!filter.trim()) {
      setHits([])
      return
    }
    let stale = false
    const t = setTimeout(() => {
      void window.stage.songSearch(filter).then((r) => !stale && setHits(r))
    }, 120)
    return () => {
      stale = true
      clearTimeout(t)
    }
  }, [filter])

  const addSong = async (id: string): Promise<void> => {
    const song = await window.stage.songGet(id)
    if (!song) return
    const { title, text, kind, footer, arrangement } = song
    dispatch({ type: 'addItem', item: { title, text, kind, footer, arrangement } })
    notify(`Added “${song.title}” to the service.`)
  }

  const run = async (p: Promise<string | null>): Promise<void> => notify(await p)
  const add = (kind: 'text' | 'song'): void => {
    dispatch({
      type: 'addItem',
      item: kind === 'song' ? { title: 'New song', text: '[Verse 1]\n\n[Chorus]\n', kind: 'song', arrangement: '' } : { title: 'New item', text: '', kind: 'text' }
    })
    setMenu(false)
  }

  return (
    <aside className="playlist panel">
      <div className="mode-tabs">
        <button className={mode === 'service' ? 'active' : ''} onClick={() => setMode('service')}>
          Service
        </button>
        <button className={mode === 'library' ? 'active' : ''} onClick={() => setMode('library')}>
          Library <span className="count">{state.library.length}</span>
        </button>
      </div>

      {mode === 'service' ? (
        <>
          <div className="service-file" title={state.serviceFile ?? 'Not saved to a file yet'}>
            {base(state.serviceFile)}
          </div>
          <div className="file-row">
            <button
              title="Start an empty service"
              onClick={() => confirm('Start a new, empty service? Unsaved changes to this service will be lost.') && dispatch({ type: 'newService' })}
            >
              New
            </button>
            <button title="Open a service file (Ctrl+O)" onClick={() => void run(window.stage.openService())}>
              Open…
            </button>
            <button title="Save (Ctrl+S)" onClick={() => void run(window.stage.saveService(false))}>
              Save
            </button>
            <button title="Save as a new file" onClick={() => void run(window.stage.saveService(true))}>
              Save as…
            </button>
          </div>
          <div className="panel-head">
            <h2>Items</h2>
            <div className="menu-wrap">
              <button onClick={() => setMenu(!menu)}>+ Add ▾</button>
              {menu && (
                <div className="menu" onMouseLeave={() => setMenu(false)}>
                  <button onClick={() => add('text')}>Text slides</button>
                  <button onClick={() => add('song')}>Song</button>
                  <button
                    onClick={() => {
                      setMenu(false)
                      void run(window.stage.importSlides('images'))
                    }}
                  >
                    Pictures as slides…
                  </button>
                  <button
                    onClick={() => {
                      setMenu(false)
                      notify('Importing the presentation… this can take a moment.')
                      void window.stage
                        .importSlides('powerpoint')
                        .then((e) => notify(e ?? 'Imported into the Presentations tab. It joins the service when you put a slide on screen.'))
                    }}
                  >
                    Presentation (PowerPoint, PDF)…
                  </button>
                </div>
              )}
            </div>
          </div>
          <ol>
            {state.items.length === 0 && <li className="empty-li">Empty service. Add items, songs from the Library, or scripture from the Bible tab.</li>}
            {state.items.map((item, i) => {
              const count = slidesOf(item).length
              const live = state.live.itemId === item.id
              return (
                <li key={item.id} className={`${item.id === selectedId ? 'selected' : ''} ${live ? 'live' : ''}`} onClick={() => onSelect(item.id)}>
                  <div className="item-title">
                    <span className="kind">{KIND_ICON[item.kind ?? 'text']}</span>
                    {item.title || 'Untitled'}
                  </div>
                  <div className="item-meta">
                    {live && <span className="live-dot">LIVE</span>}
                    {count} slide{count === 1 ? '' : 's'}
                  </div>
                  <div className="item-actions" onClick={(e) => e.stopPropagation()}>
                    <button disabled={i === 0} onClick={() => dispatch({ type: 'moveItem', id: item.id, delta: -1 })} title="Move up">
                      ↑
                    </button>
                    <button disabled={i === state.items.length - 1} onClick={() => dispatch({ type: 'moveItem', id: item.id, delta: 1 })} title="Move down">
                      ↓
                    </button>
                    <button onClick={() => confirm(`Remove "${item.title}" from the service?`) && dispatch({ type: 'deleteItem', id: item.id })} title="Remove">
                      ✕
                    </button>
                  </div>
                </li>
              )
            })}
          </ol>
        </>
      ) : (
        <>
          <div className="panel-head lib-head">
            <input
              className="search"
              autoFocus
              placeholder="PTH12 · PEH 1 · title or words…"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              onKeyDown={(e) => {
                // Enter adds the best match to the service, like EasyWorship's quick search.
                if (e.key === 'Enter' && hits[0]) void addSong(hits[0].id)
                if (e.key === 'ArrowDown' && hits[0]) onSongSelect(hits[0].id)
              }}
            />
          </div>
          <div className="lib-tools">
            <span className="muted">{songCount ? `${songCount.toLocaleString()} songs` : 'No songs imported yet'}</span>
            <button
              title="Import songs (and a Twi Bible) from an EasyWorship profile folder"
              onClick={() => {
                notify('Choose your EasyWorship profile folder (the one with “v6.1” and “Resources” inside)…')
                void window.stage.importEasyWorship().then((msg) => {
                  notify(msg)
                  void window.stage.songCount().then(setSongCount)
                })
              }}
            >
              Import EasyWorship…
            </button>
          </div>
          {hits.length > 0 && (
            <ol className="song-hits">
              {hits.map((h) => (
                <li key={h.id} className={h.id === songId ? 'selected' : ''} onClick={() => onSongSelect(h.id)} onDoubleClick={() => void addSong(h.id)}>
                  <div className="item-title">
                    <span className="kind">♪</span>
                    {h.code ? (
                      <>
                        <b className="song-code">{h.code}</b> {h.title.replace(/^[A-Za-z]{1,5}\s?\d{1,4}\s*/, '')}
                      </>
                    ) : (
                      h.title
                    )}
                  </div>
                  <div className="item-meta">{h.preview}</div>
                  <div className="item-actions" onClick={(e) => e.stopPropagation()}>
                    <button title="Add to the service (or double-click / Enter)" onClick={() => void addSong(h.id)}>
                      + Service
                    </button>
                  </div>
                </li>
              ))}
            </ol>
          )}
          {filter && hits.length === 0 && songCount > 0 && <p className="hint lib-none">No songs match “{filter}”.</p>}
          {state.library.length > 0 && <h2 className="lib-sub">Saved items</h2>}
          <ol>
            {state.library
              .filter((l) => !filter || `${l.title}\n${l.text}`.toLowerCase().includes(filter.toLowerCase()))
              .map((item) => (
                <li key={item.id} className={item.id === libraryId ? 'selected' : ''} onClick={() => onLibrarySelect(item.id)}>
                  <div className="item-title">
                    <span className="kind">{KIND_ICON[item.kind ?? 'text']}</span>
                    {item.title}
                  </div>
                  <div className="item-actions" onClick={(e) => e.stopPropagation()}>
                    <button title="Add to the service" onClick={() => dispatch({ type: 'addFromLibrary', id: item.id })}>
                      + Service
                    </button>
                    <button title="Delete from library" onClick={() => confirm(`Delete "${item.title}" from the library?`) && dispatch({ type: 'deleteLibraryItem', id: item.id })}>
                      ✕
                    </button>
                  </div>
                </li>
              ))}
          </ol>
        </>
      )}
    </aside>
  )
}
