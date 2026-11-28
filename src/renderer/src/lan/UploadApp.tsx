import { useEffect, useRef, useState } from 'react'
import { getPin, setPin } from './lanShim'
import { PinScreen } from './RemoteApp'

/*
 * Phone page (/upload): send photos, videos, presentations or any other file to SimPresenter over the church
 * network. Files go one at a time with a progress bar; big videos stream straight to the computer's disk.
 * Pictures and videos land in the media library, PowerPoint / PDF in the Presentations tab.
 */

interface Job {
  id: number
  file: File
  progress: number // 0..1
  state: 'waiting' | 'sending' | 'done' | 'failed'
  message: string
}

const DONE_TEXT: Record<string, string> = {
  image: 'Added to Media',
  video: 'Added to Media',
  presentation: 'Importing into Presentations',
  other: 'Saved on the computer'
}

function size(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`
  if (bytes >= 1e6) return `${(bytes / 1e6).toFixed(1)} MB`
  return `${Math.max(1, Math.round(bytes / 1e3))} KB`
}

/** Sends one file; resolves with the server's answer. */
function send(file: File, onProgress: (p: number) => void): Promise<{ status: number; body: { ok?: boolean; kind?: string; error?: string } }> {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', '/api/upload')
    xhr.setRequestHeader('X-Pin', getPin())
    xhr.setRequestHeader('X-Filename', encodeURIComponent(file.name || 'file'))
    xhr.setRequestHeader('Content-Type', 'application/octet-stream')
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total)
    xhr.onload = () => {
      let body = {}
      try {
        body = JSON.parse(xhr.responseText)
      } catch {
        // not JSON
      }
      resolve({ status: xhr.status, body })
    }
    xhr.onerror = () => resolve({ status: 0, body: { error: 'Lost the connection to the computer. Is the phone on the church Wi-Fi?' } })
    xhr.send(file)
  })
}

export function UploadApp(): React.JSX.Element {
  const [authed, setAuthed] = useState(() => getPin() !== '')
  const [jobs, setJobs] = useState<Job[]>([])
  const nextId = useRef(1)
  const busy = useRef(false)
  const picker = useRef<HTMLInputElement>(null)
  const mediaPicker = useRef<HTMLInputElement>(null)

  const update = (id: number, patch: Partial<Job>): void => setJobs((js) => js.map((j) => (j.id === id ? { ...j, ...patch } : j)))

  // Send waiting files one after another, only while signed in with a PIN (a refused PIN pauses the queue
  // until a new one is entered, rather than retrying over and over).
  useEffect(() => {
    if (busy.current || !authed) return
    const job = jobs.find((j) => j.state === 'waiting')
    if (!job) return
    busy.current = true
    update(job.id, { state: 'sending', progress: 0 })
    void send(job.file, (p) => update(job.id, { progress: p })).then(({ status, body }) => {
      busy.current = false
      if (status === 403) {
        setPin('')
        setAuthed(false)
        update(job.id, { state: 'waiting', progress: 0 })
        return
      }
      if (status === 200 && body.ok) update(job.id, { state: 'done', progress: 1, message: DONE_TEXT[body.kind ?? 'other'] ?? 'Sent' })
      else update(job.id, { state: 'failed', message: body.error ?? `Failed (error ${status})` })
    })
  }, [jobs, authed])

  const add = (list: FileList | null): void => {
    if (!list || list.length === 0) return
    const added = Array.from(list, (file) => ({ id: nextId.current++, file, progress: 0, state: 'waiting' as const, message: '' }))
    setJobs((js) => [...added, ...js])
  }

  if (!authed) return <PinScreen title="Send files to SimPresenter" onDone={() => setAuthed(true)} />

  const sending = jobs.filter((j) => j.state === 'waiting' || j.state === 'sending').length
  const done = jobs.filter((j) => j.state === 'done').length

  return (
    <div className="remote upload">
      <header>
        <span>Send to SimPresenter</span>
        <a className="link" href="/remote">
          Remote
        </a>
      </header>

      <input ref={mediaPicker} type="file" accept="image/*,video/*" multiple hidden onChange={(e) => (add(e.target.files), (e.target.value = ''))} />
      <input ref={picker} type="file" multiple hidden onChange={(e) => (add(e.target.files), (e.target.value = ''))} />
      <button className="big primary" onClick={() => mediaPicker.current?.click()}>
        📷 Photos &amp; videos
      </button>
      <button className="big" onClick={() => picker.current?.click()}>
        📄 Any file (PowerPoint, PDF…)
      </button>
      <p className="hint">
        Photos and videos go to the Media library, PowerPoint and PDF files to Presentations. Everything is also saved in Documents\SimPresenter\From phones on
        the computer. Keep this page open until sending finishes.
      </p>

      {jobs.length > 0 && (
        <div className="label">
          {sending > 0 ? `Sending ${sending} file${sending === 1 ? '' : 's'}…` : `Done: ${done} of ${jobs.length} sent`}
          {sending === 0 && (
            <button className="link" onClick={() => setJobs([])}>
              Clear list
            </button>
          )}
        </div>
      )}
      <ul className="uploads">
        {jobs.map((j) => (
          <li key={j.id} className={j.state}>
            <div className="up-row">
              <span className="up-name">{j.file.name || 'file'}</span>
              <span className="up-size">{size(j.file.size)}</span>
            </div>
            <div className="up-bar">
              <span style={{ width: `${Math.round((j.state === 'done' ? 1 : j.progress) * 100)}%` }} />
            </div>
            <div className="up-row">
              <span className="up-status">
                {j.state === 'waiting'
                  ? 'Waiting…'
                  : j.state === 'sending'
                    ? `Sending… ${Math.round(j.progress * 100)}%`
                    : j.state === 'done'
                      ? `✓ ${j.message}`
                      : `✕ ${j.message}`}
              </span>
              {j.state === 'failed' && (
                <button className="link" onClick={() => update(j.id, { state: 'waiting', progress: 0, message: '' })}>
                  Try again
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}
