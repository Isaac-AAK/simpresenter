import { useEffect, useRef, useState } from 'react'
import { useDialogFocus } from '../common/useDialogFocus'
import { mediaUrl, type ShowState } from '../../../shared/types'
import { dispatch } from '../common/show'

/*
 * A big look at an image or video in the media library before it goes anywhere: play and scrub videos
 * (sound off unless turned on, since it plays from this computer), step through the library with ← →,
 * and send it to the audience screen or the LED wall from here. Esc closes.
 */

export const MEDIA_PREVIEW_EVENT = 'simpresenter:media-preview'
export function openMediaPreview(mediaId: string): void {
  window.dispatchEvent(new CustomEvent(MEDIA_PREVIEW_EVENT, { detail: mediaId }))
}

export function MediaPreview({ state, mediaId, onClose }: { state: ShowState; mediaId: string; onClose: () => void }): React.JSX.Element | null {
  const library = state.media.filter((m) => !m.hidden)
  const [id, setId] = useState(mediaId)
  const index = library.findIndex((m) => m.id === id)
  const file = library[index]
  const [info, setInfo] = useState('')
  const box = useRef<HTMLDivElement>(null)
  useDialogFocus(box)
  useEffect(() => setInfo(''), [id])

  const step = (d: number): void => {
    if (library.length === 0) return
    setId(library[(index + d + library.length) % library.length].id)
  }

  // While the preview is open its keys win: ← → browse, Esc closes. (Otherwise they'd move the live slides.)
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const typing = e.target instanceof HTMLElement && ['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)
      if (e.key === 'Escape') onClose()
      else if (!typing && (e.key === 'ArrowRight' || e.key === 'PageDown')) step(1)
      else if (!typing && (e.key === 'ArrowLeft' || e.key === 'PageUp')) step(-1)
      else if (e.key !== ' ' && e.key !== 'ArrowUp' && e.key !== 'ArrowDown' && !/^F\d$/.test(e.key)) return
      // Space plays/pauses the focused video itself; never let it (or the arrows) reach the slide shortcuts.
      e.stopPropagation()
      if (e.key !== ' ') e.preventDefault()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  })

  useEffect(() => {
    if (!file) onClose()
  }, [file, onClose])
  if (!file) return null

  const bg = state.background
  const onAudience = (bg.kind === 'image' || bg.kind === 'video') && bg.mediaId === file.id && !state.backgroundCleared
  const onLed = state.led.live?.mediaId === file.id

  return (
    <div className="media-preview" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="mp-box" ref={box} role="dialog" aria-modal="true" aria-labelledby="mp-name" tabIndex={-1}>
        <div className="mp-head">
          <b className="mp-name" id="mp-name" title={file.path}>
            {file.name}
          </b>
          <span className="muted">
            {file.kind === 'video' ? 'Video' : 'Image'} · {index + 1} of {library.length}
            {info && ` · ${info}`}
          </span>
          <div className="spacer" />
          <button onClick={onClose} title="Close (Esc)" aria-label="Close preview">
            ✕
          </button>
        </div>

        <div className="mp-stage">
          {library.length > 1 && (
            <button className="mp-arrow left" title="Previous (←)" aria-label="Previous" onClick={() => step(-1)}>
              ‹
            </button>
          )}
          {file.kind === 'image' ? (
            <img
              key={file.id}
              src={mediaUrl(file.id)}
              alt=""
              onLoad={(e) => setInfo(`${e.currentTarget.naturalWidth}×${e.currentTarget.naturalHeight}`)}
            />
          ) : (
            <video
              key={file.id}
              src={mediaUrl(file.id)}
              controls
              autoPlay
              muted
              onLoadedMetadata={(e) => {
                const v = e.currentTarget
                const s = Math.round(v.duration)
                setInfo(`${v.videoWidth}×${v.videoHeight} · ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`)
              }}
            />
          )}
          {library.length > 1 && (
            <button className="mp-arrow right" title="Next (→)" aria-label="Next" onClick={() => step(1)}>
              ›
            </button>
          )}
        </div>

        <div className="mp-actions">
          <button
            className={onAudience ? 'primary' : ''}
            title="Show full screen on the audience screen (videos play with sound)"
            onClick={() => dispatch({ type: 'setBackground', background: { kind: file.kind, mediaId: file.id }, sound: true })}
          >
            {onAudience ? '● On audience' : '▶ Audience'}
          </button>
          <button className={onLed ? 'primary' : ''} title="Show on the LED wall" onClick={() => dispatch({ type: 'ledShow', mediaId: file.id })}>
            {onLed ? '● On LED wall' : '▶ LED wall'}
          </button>
          <div className="spacer" />
          {file.kind === 'video' && <span className="hint">Preview sound plays on this computer: it starts muted.</span>}
          <button
            className="link"
            title="Remove from the library (the file itself is kept)"
            onClick={() => {
              const nextId = library.length > 1 ? library[(index + 1) % library.length].id : null
              dispatch({ type: 'removeMedia', id: file.id })
              if (nextId) setId(nextId)
              else onClose()
            }}
          >
            Remove from library
          </button>
        </div>
      </div>
    </div>
  )
}
