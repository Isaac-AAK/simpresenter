import { app, BrowserWindow, screen, type Display } from 'electron'
import { join } from 'node:path'
import { OUTPUT_NAMES, type DisplayInfo, type OutputMode, type OutputName, type ShowState } from '../shared/types'
import { logError } from './log'
import type { StateStore } from './state'

type Page = 'control' | OutputName

const TITLES: Record<Page, string> = { control: 'SimPresenter', audience: 'Audience Output', stage: 'Stage Display', led: 'LED Wall', lower: 'Lower Third' }

function loadPage(win: BrowserWindow, page: Page, query = ''): void {
  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (!app.isPackaged && devUrl) void win.loadURL(`${devUrl}/${page}.html${query ? '?' + query : ''}`)
  else void win.loadFile(join(__dirname, `../renderer/${page}.html`), query ? { search: query } : undefined)
}

export function createWindow(
  page: Page,
  options: Electron.BrowserWindowConstructorOptions = {},
  extra: { offscreen?: boolean; query?: string } = {}
): BrowserWindow {
  const win = new BrowserWindow({
    title: TITLES[page],
    backgroundColor: page === 'control' ? '#16181d' : '#000000',
    show: false,
    autoHideMenuBar: true,
    ...options,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      offscreen: extra.offscreen ?? false,
      // Output windows never get clicked, so video with sound must be allowed to start on its own.
      autoplayPolicy: 'no-user-gesture-required'
    }
  })
  if (!extra.offscreen) win.once('ready-to-show', () => win.show())
  // Pages are local; never navigate away or open new windows.
  win.webContents.on('will-navigate', (e) => e.preventDefault())
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  // If a window's page crashes or freezes mid-service, bring it straight back. The show lives in the
  // main process, so the reloaded page picks up exactly where it was.
  let crashes: number[] = []
  win.webContents.on('render-process-gone', (_e, details) => {
    if (details.reason === 'clean-exit') return
    const now = Date.now()
    crashes = [...crashes.filter((t) => now - t < 60_000), now]
    if (crashes.length > 5) {
      logError(`window ${page}`, `page ${details.reason} again: 5 restarts in a minute, giving up`)
      return // something is badly wrong; don't spin
    }
    logError(`window ${page}`, `page ${details.reason} (exit code ${details.exitCode}); reloading`)
    setTimeout(() => !win.isDestroyed() && loadPage(win, page, extra.query), 300)
  })
  if (page !== 'control') {
    // Output windows never wait on the operator, so a freeze is never "busy": restart the page.
    win.on('unresponsive', () => {
      logError(`window ${page}`, 'page stopped responding; restarting it')
      if (!win.isDestroyed()) win.webContents.forcefullyCrashRenderer()
    })
  }
  if (!app.isPackaged) {
    win.webContents.on('console-message', (e) => console.log(`[${page}] ${e.message}`))
  }
  loadPage(win, page, extra.query)
  return win
}

function describeDisplays(): DisplayInfo[] {
  const primaryId = screen.getPrimaryDisplay().id
  return screen.getAllDisplays().map((d, i) => ({
    id: d.id,
    label: d.label || `Display ${i + 1}`,
    width: Math.round(d.size.width * d.scaleFactor),
    height: Math.round(d.size.height * d.scaleFactor),
    primary: d.id === primaryId
  }))
}

const sameMode = (a: OutputMode, b: OutputMode): boolean => JSON.stringify(a) === JSON.stringify(b)

/**
 * Opens, moves and closes the audience/stage output windows to match the show state,
 * and re-places them when monitors are plugged in or removed.
 */
export class OutputManager {
  private windows: Partial<Record<OutputName, { win: BrowserWindow; mode: OutputMode; displayId?: number }>> = {}
  /** Set while the app shuts down, so closing windows doesn't switch outputs off for next time. */
  private quitting = false

  constructor(private store: StateStore) {
    app.on('before-quit', () => (this.quitting = true))
    store.patch({ displays: describeDisplays() })
    const refresh = (): void => {
      store.patch({ displays: describeDisplays() })
      this.sync(store.get(), true)
    }
    screen.on('display-added', refresh)
    screen.on('display-removed', refresh)
    screen.on('display-metrics-changed', refresh)
    this.sync(store.get())
  }

  sync(state: ShowState, displaysChanged = false): void {
    for (const name of OUTPUT_NAMES) {
      const mode = state.outputs[name]
      const open = this.windows[name]
      const display = mode.kind === 'display' ? screen.getAllDisplays().find((d) => d.id === mode.displayId) : undefined

      // Unchanged mode, and (for display mode) still on the same monitor: just refit bounds if monitors changed.
      if (open && !open.win.isDestroyed() && sameMode(open.mode, mode) && (mode.kind !== 'display' || display)) {
        if (displaysChanged && display) this.fit(open.win, display)
        continue
      }
      this.close(name)
      if (mode.kind === 'off') continue
      if (mode.kind === 'display' && !display) continue // monitor missing: wait until it comes back

      const win =
        mode.kind === 'window'
          ? createWindow(name, { width: 960, height: 540, minWidth: 320, minHeight: 180 })
          : createWindow(name, { frame: false, ...display!.bounds })
      if (display) {
        win.once('ready-to-show', () => this.fit(win, display))
      }
      // Closing an output window by hand (e.g. Alt+F4) turns that output off so it doesn't reopen.
      // Not when the whole app is closing: the outputs should come back next time.
      win.on('closed', () => {
        if (this.windows[name]?.win === win) {
          delete this.windows[name]
          if (!this.quitting) this.store.dispatch({ type: 'setOutput', output: name, mode: { kind: 'off' } })
        }
      })
      this.windows[name] = { win, mode }
    }
  }

  private fit(win: BrowserWindow, display: Display): void {
    win.setFullScreen(false)
    win.setBounds(display.bounds)
    win.setFullScreen(true)
  }

  private close(name: OutputName): void {
    const open = this.windows[name]
    delete this.windows[name]
    if (open && !open.win.isDestroyed()) open.win.destroy()
  }

  closeAll(): void {
    this.quitting = true
    for (const name of OUTPUT_NAMES) this.close(name)
  }
}

/** Shows a big number on every monitor for a few seconds so the operator knows which is which. */
export function identifyDisplays(): void {
  screen.getAllDisplays().forEach((d, i) => {
    const win = new BrowserWindow({
      ...d.bounds,
      frame: false,
      transparent: true,
      alwaysOnTop: true,
      focusable: false,
      skipTaskbar: true,
      webPreferences: { sandbox: true, contextIsolation: true }
    })
    win.setIgnoreMouseEvents(true)
    const html = `<body style="margin:0;display:flex;align-items:center;justify-content:center;height:100vh;
      font:bold 40vh 'Segoe UI',sans-serif;color:#fff;background:rgba(0,0,0,.45);
      text-shadow:0 0 30px #000">${i + 1}<div style="position:absolute;bottom:6vh;font-size:4vh">
      ${d.label || 'Display ' + (i + 1)} · ${d.size.width}×${d.size.height}</div></body>`
    void win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html))
    setTimeout(() => !win.isDestroyed() && win.destroy(), 3000)
  })
}
