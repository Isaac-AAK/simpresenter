import { useCallback, useEffect, useRef, useState } from 'react'
import type { Item } from '../../../shared/types'
import { ErrorBoundary } from '../common/ErrorBoundary'
import { dispatch, useShow } from '../common/show'
import { BiblePanel } from './BiblePanel'
import { ItemView } from './ItemView'
import { LedPanel } from './LedPanel'
import { Playlist } from './Playlist'
import { SettingsPanel } from './SettingsPanel'
import { SidePanel } from './SidePanel'
import { SongsPanel } from './SongsPanel'
import { StageLayoutEditor } from './StageLayoutEditor'
import { Toolbar } from './Toolbar'
import { useAutoLive } from './ListenBar'
import { useListenCapture } from './listenInput'
import { PRESENTER_OPEN_EVENT, PresenterView } from './PresenterView'
import { PresentationsPanel } from './PresentationsPanel'
import { Onboarding } from './Onboarding'
import { MEDIA_PREVIEW_EVENT, MediaPreview } from './MediaPreview'

type Tab = 'slides' | 'songs' | 'bible' | 'led' | 'layout' | 'presentations' | 'settings'

const isTyping = (t: EventTarget | null): boolean =>
  t instanceof HTMLElement && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))

/** Operator shortcuts. Page Up/Down also covers most presentation clickers. */
function useShortcuts(notify: (m: string | null) => void): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.ctrlKey && !e.altKey && (e.key === 's' || e.key === 'o')) {
        e.preventDefault()
        void (e.key === 's' ? window.stage.saveService(e.shiftKey) : window.stage.openService()).then(notify)
        return
      }
      if (isTyping(e.target) || e.ctrlKey || e.altKey || e.metaKey) return
      const map: Record<string, Parameters<typeof dispatch>[0]> = {
        ArrowRight: { type: 'next' },
        ArrowDown: { type: 'next' },
        PageDown: { type: 'next' },
        ' ': { type: 'next' },
        ArrowLeft: { type: 'prev' },
        ArrowUp: { type: 'prev' },
        PageUp: { type: 'prev' },
        F1: { type: 'clearText' },
        F2: { type: 'clearBackground' },
        F3: { type: 'clearAll' },
        Escape: { type: 'toggleBlack' }
      }
      const action = map[e.key]
      if (action) {
        e.preventDefault()
        dispatch(action)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [notify])
}

export function App(): React.JSX.Element {
  const state = useShow()
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [libraryId, setLibraryId] = useState<string | null>(null)
  /** A song from the song database being previewed (not part of the show until added). */
  const [dbSong, setDbSong] = useState<Item | null>(null)
  const [tab, setTab] = useState<Tab>('slides')
  const [notice, setNotice] = useState<string | null>(null)
  /** Item the presenter view was opened on, while it's open. */
  const [presenterId, setPresenterId] = useState<string | null>(null)
  useEffect(() => {
    const open = (e: Event): void => setPresenterId((e as CustomEvent<string>).detail)
    window.addEventListener(PRESENTER_OPEN_EVENT, open)
    return () => window.removeEventListener(PRESENTER_OPEN_EVENT, open)
  }, [])
  const [previewId, setPreviewId] = useState<string | null>(null)
  const closePreview = useCallback(() => setPreviewId(null), [])
  useEffect(() => {
    const open = (e: Event): void => setPreviewId((e as CustomEvent<string>).detail)
    window.addEventListener(MEDIA_PREVIEW_EVENT, open)
    return () => window.removeEventListener(MEDIA_PREVIEW_EVENT, open)
  }, [])
  useShortcuts(setNotice)
  useAutoLive(state)
  useListenCapture(state)

  // Tell the operator when a file arrives from a phone.
  const newest = state?.received?.[0]
  const seenReceived = useRef<string | null | undefined>(undefined)
  useEffect(() => {
    if (seenReceived.current === undefined) {
      seenReceived.current = newest?.id ?? null
      return
    }
    if (!newest || newest.id === seenReceived.current) return
    seenReceived.current = newest.id
    const where =
      newest.kind === 'image' || newest.kind === 'video'
        ? 'added to Media (Media / LED tab)'
        : newest.kind === 'presentation'
          ? 'importing into the Presentations tab'
          : 'saved in Documents\\SimPresenter\\From phones'
    setNotice(`📱 Received “${newest.name}” from a phone: ${where}.`)
  }, [newest?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!notice) return
    const t = setTimeout(() => setNotice(null), 6000)
    return () => clearTimeout(t)
  }, [notice])

  // Follow the live item, so moving past the end of an item shows the next one,
  // and changing slides (e.g. with a clicker) brings the slides tab back into view.
  const liveId = state?.live.itemId ?? null
  const liveIndex = state?.live.slideIndex ?? 0
  useEffect(() => {
    if (!liveId) return
    setSelectedId(liveId)
    setLibraryId(null)
    setDbSong(null)
    setTab((t) => (t === 'bible' || t === 'songs' || t === 'presentations' ? t : 'slides'))
  }, [liveId, liveIndex])

  if (!state) return <div className="loading">Loading…</div>

  const libraryItem = libraryId ? state.library.find((l) => l.id === libraryId) : undefined
  const selected = state.items.find((i) => i.id === selectedId) ?? state.items[0] ?? null
  const tabs: [Tab, string][] = [
    ['slides', 'Slides'],
    ['songs', 'Songs'],
    ['bible', 'Bible'],
    ['led', 'Media / LED'],
    ['layout', 'Stage Layout'],
    ['presentations', 'Presentations'],
    ['settings', 'Settings']
  ]

  return (
    <div className="app">
      <Toolbar state={state} />
      <ErrorBoundary>
        <Playlist
          state={state}
          selectedId={libraryItem || dbSong ? null : (selected?.id ?? null)}
          libraryId={libraryItem?.id ?? null}
          songId={dbSong?.id ?? null}
          notify={setNotice}
          onSelect={(id) => {
            setSelectedId(id)
            setLibraryId(null)
            setDbSong(null)
            setTab('slides')
          }}
          onLibrarySelect={(id) => {
            setLibraryId(id)
            setDbSong(null)
            setTab('slides')
          }}
          onSongSelect={(id) => {
            void window.stage.songGet(id).then((song) => {
              setDbSong(song)
              setLibraryId(null)
              setTab('slides')
            })
          }}
        />
      </ErrorBoundary>
      <main className="center">
        <nav className="tabs">
          {tabs.map(([id, label]) => (
            <button key={id} className={tab === id ? 'active' : ''} onClick={() => setTab(id)}>
              {label}
              {id === 'led' && state.led.live && <span className="live-dot tab-dot">LIVE</span>}
            </button>
          ))}
        </nav>
        {notice && (
          <div className="notice" onClick={() => setNotice(null)}>
            {notice}
          </div>
        )}
        <ErrorBoundary key={tab}>
          {tab === 'songs' ? (
            <SongsPanel state={state} notify={setNotice} />
          ) : tab === 'bible' ? (
            <BiblePanel />
          ) : tab === 'led' ? (
            <LedPanel state={state} />
          ) : tab === 'layout' ? (
            <StageLayoutEditor state={state} />
          ) : tab === 'presentations' ? (
            <PresentationsPanel state={state} notify={setNotice} />
          ) : tab === 'settings' ? (
            <SettingsPanel state={state} />
          ) : dbSong ? (
            <ItemView key={`db-${dbSong.id}`} state={state} item={dbSong} library external />
          ) : libraryItem ? (
            <ItemView key={`lib-${libraryItem.id}`} state={state} item={libraryItem} library />
          ) : selected ? (
            <ItemView key={selected.id} state={state} item={selected} />
          ) : (
            <div className="empty">Add an item to get started.</div>
          )}
        </ErrorBoundary>
      </main>
      <SidePanel state={state} />
      {presenterId && (
        <ErrorBoundary>
          <PresenterView state={state} itemId={presenterId} onClose={() => setPresenterId(null)} />
        </ErrorBoundary>
      )}
      {!state.onboarded && (
        <ErrorBoundary>
          <Onboarding state={state} />
        </ErrorBoundary>
      )}
      {previewId && (
        <ErrorBoundary>
          <MediaPreview key={previewId} state={state} mediaId={previewId} onClose={closePreview} />
        </ErrorBoundary>
      )}
    </div>
  )
}
