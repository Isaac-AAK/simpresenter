import { app, BrowserWindow, utilityProcess, type UtilityProcess } from 'electron'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { FoundRef } from '../shared/spokenRef'
import type { HeardVerse, ShowState } from '../shared/types'
import { lookup } from './bible'
import { logError } from './log'
import type { StateStore } from './state'
import { VerseFinder } from './verseFinder'

/** The same reference heard again this soon isn't listed twice. */
const REPEAT_MS = 45_000
const KEEP = 12

/** The speech model and voice detector: next to the app when installed, in resources/speech when developing. */
export const speechModelDir = (): string => (app.isPackaged ? join(process.resourcesPath, 'speech') : join(app.getAppPath(), 'resources', 'speech'))

/**
 * Listens for Bible references. The control window captures the chosen sound input and streams it here; a helper
 * process (listenWorker) turns speech into text with an offline speech model, and VerseFinder picks out the
 * references. Heard references go into `state.heard`; the control window puts them live.
 */
export class SpeechListener {
  private worker: UtilityProcess | null = null
  private ready = false
  private finder = new VerseFinder((ref) => this.exists(ref))
  private failures: number[] = []
  private stopping = false

  constructor(private store: StateStore) {}

  sync(state: ShowState): void {
    const { enabled } = state.listen
    if (enabled && !this.worker) this.start()
    if (!enabled && this.worker) this.stop()
  }

  /** Sound from the input, captured by the control window (16 kHz, 16-bit, mono PCM). */
  feed(pcm: unknown): void {
    if (!this.worker || !this.ready) return
    // Over IPC it arrives as an ArrayBuffer or a typed array, depending on the Electron version.
    const buf = pcm instanceof ArrayBuffer ? new Uint8Array(pcm) : ArrayBuffer.isView(pcm) ? new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength) : null
    if (buf && buf.length <= 64_000) this.worker.postMessage({ type: 'audio', pcm: buf.slice() })
  }

  private start(): void {
    this.stopping = false
    this.ready = false
    const dir = speechModelDir()
    if (!existsSync(join(dir, 'moonshine-base-en', 'encoder_model.ort'))) {
      this.store.patch({ listenStatus: 'The speech model is missing from this installation. Reinstall SimPresenter.' })
      this.store.dispatch({ type: 'listenSettings', patch: { enabled: false } })
      return
    }
    const worker = utilityProcess.fork(join(__dirname, 'listenWorker.js'), [], { serviceName: 'SimPresenter Listen', stdio: 'pipe' })
    this.worker = worker
    this.store.patch({ listenStatus: 'Starting…' })
    let stderr = ''
    worker.stderr?.on('data', (d: Buffer) => (stderr = (stderr + d.toString()).slice(-2000)))
    worker.on('message', (m: { type: string; text?: string; final?: boolean }) => {
      if (this.worker !== worker) return
      if (m.type === 'ready') {
        this.ready = true
        this.store.patch({ listenStatus: 'listening' })
      } else if (m.type === 'heard' && m.text) {
        // Hearing again after a passing problem: stop showing it.
        if (this.store.get().listenStatus.startsWith('Listening problem')) this.store.patch({ listenStatus: 'listening' })
        this.heard(m.text, !!m.final)
      } else if (m.type === 'error') {
        logError('listen', m.text)
        this.store.patch({ listenStatus: `Listening problem: ${m.text}` })
      }
    })
    worker.on('exit', (code) => {
      if (this.worker !== worker) return
      this.worker = null
      this.ready = false
      this.sendLevel(0)
      if (this.stopping) return
      if (stderr.trim()) logError('listen', stderr.trim())
      // Stopped unexpectedly: start again, unless it keeps happening.
      const now = Date.now()
      this.failures = [...this.failures.filter((t) => now - t < 60_000), now]
      if (this.failures.length > 3 || code === 2) {
        const status = this.store.get().listenStatus
        this.store.patch({ listenStatus: status.startsWith('Listening problem') ? status : `Listening stopped (code ${code}). See errors.log.` })
        this.store.dispatch({ type: 'listenSettings', patch: { enabled: false } })
        return
      }
      setTimeout(() => this.sync(this.store.get()), 1000)
    })
    worker.postMessage({ type: 'start', dir })
  }

  stop(): void {
    this.stopping = true
    const worker = this.worker
    this.worker = null
    this.ready = false
    if (worker) {
      worker.postMessage({ type: 'stop' })
      // If it doesn't finish by itself, end it.
      setTimeout(() => worker.kill(), 1500)
    }
    this.sendLevel(0)
    if (this.store.get().listenStatus) this.store.patch({ listenStatus: '' })
  }

  private sendLevel(level: number): void {
    for (const w of BrowserWindow.getAllWindows()) {
      if (!w.isDestroyed() && /control\.html/.test(w.webContents.getURL())) w.webContents.send('listen:level', level)
    }
  }

  /** Is this a passage that exists? "Twenty twenty-six" can sound like "Nahum 26", but Nahum has 3 chapters. */
  private exists(ref: FoundRef): boolean {
    const found = lookup(ref.label, 'KJV')
    if (typeof found === 'string') return false
    if (ref.verseStart === undefined) return true
    // The verses must all be there: "John 3:16 to 40" (John 3 has 36 verses) is most likely misheard.
    const verses = found.verses.map((v) => v.verse)
    return verses.includes(ref.verseStart) && verses.includes(ref.verseEnd ?? ref.verseStart)
  }

  /** Text from the speech helper: list the references in it. */
  private heard(text: string, final: boolean): void {
    const now = Date.now()
    for (const found of this.finder.find({ text, final, at: 0 })) {
      const state = this.store.get()
      const recent = state.heard.find((h) => h.label === found.label && now - h.at < REPEAT_MS)
      // Already listed: only worth listing again when it's now clear enough to go live by itself.
      if (recent && (recent.sure || !found.sure)) continue
      const verse: HeardVerse = { id: randomUUID(), label: found.label, at: now, confidence: found.confidence, sure: found.sure }
      this.store.patch({ heard: [verse, ...state.heard.filter((h) => h !== recent)].slice(0, KEEP) })
    }
  }
}
