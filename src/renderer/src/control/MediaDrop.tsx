import { useRef, useState, type ReactNode } from 'react'

const hasFiles = (e: React.DragEvent): boolean => Array.from(e.dataTransfer.types).includes('Files')

/**
 * Drop images and videos from Explorer (as many as you like, mixed) to add them to the media library.
 * Wraps a media area; shows a highlight while files are dragged over it.
 */
export function MediaDrop({ children, className = '' }: { children: ReactNode; className?: string }): React.JSX.Element {
  const [over, setOver] = useState(false)
  const [note, setNote] = useState('')
  const depth = useRef(0) // dragenter/leave fire for every child element; count them

  return (
    <div
      className={`media-drop ${over ? 'over' : ''} ${className}`}
      onDragEnter={(e) => {
        if (!hasFiles(e)) return
        e.preventDefault()
        depth.current++
        setOver(true)
      }}
      onDragOver={(e) => {
        if (!hasFiles(e)) return
        e.preventDefault()
        e.dataTransfer.dropEffect = 'copy'
      }}
      onDragLeave={() => {
        depth.current = Math.max(0, depth.current - 1)
        if (depth.current === 0) setOver(false)
      }}
      onDrop={(e) => {
        if (!hasFiles(e)) return
        e.preventDefault()
        depth.current = 0
        setOver(false)
        const files = Array.from(e.dataTransfer.files)
        if (files.length === 0) return
        void window.stage
          .addMediaFiles(files)
          .then(setNote)
          .catch(() => setNote('Those files could not be added.'))
      }}
    >
      {children}
      {over && <div className="media-drop-hint">Drop to add images and videos</div>}
      {note && (
        <p className="warn-text media-drop-note">
          {note}{' '}
          <button className="link" onClick={() => setNote('')}>
            OK
          </button>
        </p>
      )}
    </div>
  )
}
