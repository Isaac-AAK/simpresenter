import qrcode from 'qrcode-generator'
import { useMemo } from 'react'
import type { ReceivedFile, ShowState } from '../../../shared/types'
import { dispatch } from '../common/show'
import { useNow } from '../common/useNow'
import { openMediaPreview } from './MediaPreview'

/** A QR code as an SVG, so a phone camera can open the address. */
export function QrCode({ text, size = 132 }: { text: string; size?: number }): React.JSX.Element {
  const path = useMemo(() => {
    const qr = qrcode(0, 'M')
    qr.addData(text)
    qr.make()
    const n = qr.getModuleCount()
    let d = ''
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c + 2} ${r + 2}h1v1h-1z`
    return { d, n: n + 4 }
  }, [text])
  return (
    <svg className="qr" width={size} height={size} viewBox={`0 0 ${path.n} ${path.n}`} shapeRendering="crispEdges" role="img" aria-label={text}>
      <rect width={path.n} height={path.n} fill="#fff" />
      <path d={path.d} fill="#000" />
    </svg>
  )
}

const KIND_LABEL: Record<ReceivedFile['kind'], string> = { image: 'Image', video: 'Video', presentation: 'Presentation', other: 'File' }

function ago(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000))
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  return `${Math.floor(s / 3600)} h ago`
}

function size(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`
  if (bytes >= 1e6) return `${(bytes / 1e6).toFixed(1)} MB`
  return `${Math.max(1, Math.round(bytes / 1e3))} KB`
}

/**
 * "From phones" in the Media / LED tab: the address (and QR code) phones open to send pictures, videos and files,
 * and what has arrived so far.
 */
export function FromPhones({ state }: { state: ShowState }): React.JSX.Element {
  const now = useNow(30_000)
  const { lan, lanUrls, received } = state
  const running = lan.enabled && state.lanStatus === 'running'
  const url = lanUrls[0] ? `${lanUrls[0]}/upload` : ''

  return (
    <section className="from-phones">
      <div className="panel-head led-library-head">
        <h2>📱 From phones</h2>
        <button className="link" title="Open the folder files from phones are saved in" onClick={() => window.stage.showReceived()}>
          Open folder
        </button>
      </div>

      {!lan.enabled ? (
        <div className="fp-setup">
          <p className="hint">
            Let people send photos, videos, PowerPoints and other files from their phones over the church Wi-Fi. This turns on network access (also used by
            the phone remote and browser stage display); phones need the PIN to send anything.
          </p>
          <button className="primary" onClick={() => dispatch({ type: 'lanSettings', patch: { enabled: true } })}>
            Turn on sending from phones
          </button>
        </div>
      ) : !running ? (
        <p className="warn-text">{state.lanStatus || 'Starting network access…'}</p>
      ) : !url ? (
        <p className="warn-text">This computer isn’t connected to a network. Connect it to the church Wi-Fi or router.</p>
      ) : (
        <div className="fp-setup">
          <QrCode text={url} />
          <div className="fp-how">
            <div>
              Scan with the phone camera, or open <code>{url}</code>
            </div>
            <div>
              PIN <b className="pin">{lan.pin}</b>
            </div>
            <p className="hint">
              The phone must be on the same Wi-Fi as this computer. Pictures and videos land in the Media library below, PowerPoint and PDF files in the
              Presentations tab; everything is also saved in Documents\SimPresenter\From phones.
            </p>
          </div>
        </div>
      )}

      {received.length > 0 && (
        <ul className="fp-list">
          {received.map((r) => (
            <li key={r.id}>
              <span className={`fp-kind ${r.kind}`}>{KIND_LABEL[r.kind]}</span>
              <span className="fp-name" title={r.name}>
                {r.name}
              </span>
              <span className="fp-meta">
                {size(r.size)} · {ago(now - r.at)}
                {r.status === 'importing' && ' · importing…'}
                {r.status === 'failed' && <span className="warn-text" title={r.note}> · import failed</span>}
              </span>
              {r.mediaId && state.media.some((m) => m.id === r.mediaId) ? (
                <button className="link" onClick={() => openMediaPreview(r.mediaId!)}>
                  Preview
                </button>
              ) : null}
              <button className="link" title="Show the file in Explorer" onClick={() => window.stage.showReceived(r.path)}>
                Show
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
