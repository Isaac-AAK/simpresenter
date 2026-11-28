// Runs before anything else on the LAN pages: provides `window.stage` over HTTP instead of Electron IPC.
import type { Action, ShowState, StageApi } from '../../../shared/types'

globalThis.__MEDIA_BASE__ = '/media/'

// Timers and video positions come from the show computer's clock. Follow it, not this device's clock.
const realNow = Date.now.bind(Date)
let offset = 0
Date.now = () => realNow() + offset

const PIN_KEY = 'stage-app-pin'
export const getPin = (): string => {
  try {
    return localStorage.getItem(PIN_KEY) ?? ''
  } catch {
    return ''
  }
}
export const setPin = (pin: string): void => {
  try {
    localStorage.setItem(PIN_KEY, pin)
  } catch {
    // private mode: PIN just won't be remembered
  }
}

const listeners = new Set<(s: ShowState) => void>()
type Payload = { state: ShowState; serverNow: number }
const accept = (p: Payload): ShowState => {
  offset = p.serverNow - realNow()
  return p.state
}

function connect(): void {
  const es = new EventSource('/api/events')
  es.onmessage = (e) => {
    const state = accept(JSON.parse(e.data as string) as Payload)
    for (const l of listeners) l(state)
  }
  // EventSource reconnects by itself; nothing else to do.
}
connect()

export let lastError = ''

const notAvailable = (): Promise<never> => Promise.reject(new Error('Not available on the network pages'))

const api: StageApi = {
  getState: () =>
    fetch('/api/state')
      .then((r) => r.json() as Promise<Payload>)
      .then(accept),
  onState: (cb) => {
    listeners.add(cb)
    return () => listeners.delete(cb)
  },
  dispatch: (action: Action) => {
    void fetch('/api/action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Pin': getPin() },
      body: JSON.stringify(action)
    }).then((r) => {
      lastError = r.ok ? '' : r.status === 403 ? 'Wrong PIN' : `Error ${r.status}`
    })
  },
  importMedia: notAvailable,
  addMediaFiles: notAvailable,
  identifyDisplays: () => {},
  openService: notAvailable,
  saveService: notAvailable,
  importSlides: notAvailable,
  importPresentationFiles: notAvailable,
  bibleTranslations: notAvailable,
  bibleLookup: notAvailable,
  bibleSearch: notAvailable,
  importBible: notAvailable,
  songSearch: notAvailable,
  songGet: notAvailable,
  songCount: () => Promise.resolve(0),
  songSave: notAvailable,
  songDelete: notAvailable,
  importEasyWorship: notAvailable,
  dataStats: notAvailable,
  backupData: notAvailable,
  showDataFolder: () => {},
  showReceived: () => {},
  refreshNdiSources: () => {},
  onListenLevel: () => () => {},
  sendListenAudio: () => {}
}

window.stage = api
