import { app, MessageChannelMain, utilityProcess, webContents, type BrowserWindow, type UtilityProcess, type WebContents } from 'electron'
import { join } from 'node:path'
import { NDI_NAMES, OUTPUT_NAMES, type OutputName, type ShowState } from '../shared/types'
import { logError } from './log'
import type { StateStore } from './state'
import { createWindow } from './windows'

const SEND_NAMES = NDI_NAMES

type Role = 'audience' | 'led' | 'all'
interface Consumer {
  /** Send every Nth frame (the control-window previews don't need them all). */
  every: number
  role: Role
  /** Plays sound: a real screen, not the control-window preview or a hidden window rendering an NDI output. */
  audio: boolean
}

interface SendWindow {
  win: BrowserWindow
  key: string
}

/**
 * Runs the NDI helper process and connects it to the app:
 * - NDI sources can be shown as the audience background and on the LED wall (frames go straight from the helper to the windows)
 * - outputs can be sent as NDI sources (rendered off-screen and handed to the helper)
 */
export class NdiManager {
  private worker: UtilityProcess | null = null
  private stopping = false
  private receiving: string | null = null // routes last sent to the helper, as a key
  private consumers = new Map<WebContents, Consumer>()
  private senders: Partial<Record<OutputName, SendWindow>> = {}

  constructor(private store: StateStore) {
    this.startWorker()
    // Windows that can show an NDI background get a frame channel each time they load,
    // including windows that were opened before NDI started.
    app.on('web-contents-created', (_e, wc) => this.attach(wc))
    for (const wc of webContents.getAllWebContents()) {
      this.attach(wc)
      if (!wc.isLoading()) this.register(wc)
    }
  }

  private attach(wc: WebContents): void {
    wc.on('did-finish-load', () => this.register(wc))
    wc.once('destroyed', () => this.consumers.delete(wc))
  }

  private register(wc: WebContents): void {
    const url = wc.getURL()
    // The hidden windows that render our own NDI outputs (?ndi=1) are muted, so they don't need sound.
    const audio = !/[?&]ndi=1/.test(url)
    const consumer: Consumer | null = /control\.html/.test(url)
      ? { every: 3, role: 'all', audio: false }
      : /audience\.html/.test(url)
        ? { every: 1, role: 'audience', audio }
        : /led\.html/.test(url)
          ? { every: 1, role: 'led', audio }
          : null
    if (!consumer) return
    this.consumers.set(wc, consumer)
    this.connect(wc, consumer)
  }

  private startWorker(): void {
    const worker = utilityProcess.fork(join(__dirname, 'ndiWorker.js'), [], { serviceName: 'SimPresenter NDI', stdio: 'inherit' })
    this.worker = worker
    worker.on('message', (m: { type: string; list?: string[]; text?: string }) => {
      if (m.type === 'sources') this.store.patch({ ndiSources: m.list ?? [] })
      if (m.type === 'status') this.store.patch({ ndiStatus: m.text ?? '' })
      if (m.type === 'problem') logError('ndi', m.text ?? '')
    })
    worker.on('exit', (code) => {
      if (this.worker !== worker) return
      this.worker = null
      if (this.stopping) return
      const status = this.store.get().ndiStatus
      // A clean exit means NDI isn't available (status says why); a crash gets restarted.
      if (code === 0 && status && status !== 'ready') return
      this.store.patch({ ndiStatus: 'NDI helper stopped unexpectedly – restarting…' })
      setTimeout(() => {
        if (this.stopping) return
        this.startWorker()
        this.receiving = null
        for (const [wc, c] of this.consumers) if (!wc.isDestroyed()) this.connect(wc, c)
        this.sync(this.store.get())
      }, 2000)
    })
  }

  private connect(wc: WebContents, c: Consumer): void {
    if (!this.worker || wc.isDestroyed()) return
    const { port1, port2 } = new MessageChannelMain()
    this.worker.postMessage({ type: 'addConsumer', every: c.every, role: c.role, audio: c.audio }, [port1])
    wc.postMessage('ndi:port', null, [port2])
  }

  refreshSources(): void {
    if (!this.worker && !this.stopping) {
      this.startWorker()
      return
    }
    this.worker?.postMessage({ type: 'find' })
  }

  /** Bring receiving and sending in line with the show state. */
  sync(state: ShowState): void {
    const routes = {
      audience: state.background.kind === 'ndi' ? state.background.source : null,
      led: state.led.ndiSource ?? null,
      sound: { audience: state.ndi.sound.audience, led: state.ndi.sound.led }
    }
    const key = JSON.stringify(routes)
    if (key !== this.receiving && this.worker) {
      this.receiving = key
      this.worker.postMessage({ type: 'receive', routes })
    }

    for (const name of OUTPUT_NAMES) {
      const on = state.ndi.send[name] && !!this.worker
      // The lower third is always transparent: it's made to sit on top of a camera shot.
      const alpha = name === 'lower' || (name === 'audience' && state.ndi.audienceKey)
      const width = name === 'led' ? Math.min(state.led.width, 3840) : 1920
      const height = name === 'led' ? Math.min(state.led.height, 2160) : 1080
      const key = `${width}x${height}:${alpha}`
      const current = this.senders[name]
      if (current && (!on || current.key !== key)) {
        this.stopSender(name)
      }
      if (on && !this.senders[name]) this.startSender(name, width, height, alpha, key)
    }
  }

  private startSender(name: OutputName, width: number, height: number, alpha: boolean, key: string): void {
    const win = createWindow(
      name,
      {
        width,
        height,
        useContentSize: true,
        // Otherwise Windows shrinks the hidden window to fit a small or scaled screen (e.g. 1536×912 on a laptop).
        enableLargerThanScreen: true,
        show: false,
        frame: false,
        transparent: alpha,
        backgroundColor: alpha ? '#00000000' : '#000000'
      },
      { offscreen: true, query: alpha ? 'ndi=1&alpha=1' : 'ndi=1' }
    )
    win.setContentSize(width, height)
    win.webContents.setFrameRate(30)
    // NDI is sent without sound, and the screen output already plays the video's sound: don't play it twice.
    win.webContents.setAudioMuted(true)
    win.webContents.on('paint', (_e, _dirty, image) => {
      const data = image.toBitmap()
      let { width: w, height: h } = image.getSize()
      // On a scaled display the bitmap can be bigger than the reported size; work out the real pixel size.
      if (data.length !== w * h * 4) {
        const scale = Math.sqrt(data.length / (w * h * 4))
        w = Math.round(w * scale)
        h = Math.round(h * scale)
      }
      if (data.length !== w * h * 4) return
      this.worker?.postMessage({ type: 'send', name: SEND_NAMES[name], width: w, height: h, data, alpha })
    })
    this.senders[name] = { win, key }
  }

  private stopSender(name: OutputName): void {
    const s = this.senders[name]
    if (!s) return
    delete this.senders[name]
    if (!s.win.isDestroyed()) s.win.destroy()
    this.worker?.postMessage({ type: 'stopSend', name: SEND_NAMES[name] })
  }

  stop(): void {
    this.stopping = true
    for (const name of OUTPUT_NAMES) this.stopSender(name)
    this.worker?.kill()
    this.worker = null
  }
}
