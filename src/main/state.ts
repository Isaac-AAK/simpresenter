import { app } from 'electron'
import { randomInt, randomUUID } from 'node:crypto'
import { existsSync, readFileSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import { kvGet, kvSet } from './db'
import { RUNTIME_KEYS, type Action, type Item, type LowerThird, type ShowState, type Theme, type Timer } from '../shared/types'
import { currentSlide, slideAfter, slideBefore, slidesOf } from '../shared/slides'
import { DEFAULT_STAGE_LAYOUT } from '../shared/stageLayouts'

const WELCOME = `Welcome to SimPresenter

Add items on the left.
Leave a blank line between slides.

Use ← → to move between slides`

const AMAZING_GRACE = `[Verse 1]
Amazing grace, how sweet the sound
That saved a wretch like me

I once was lost, but now am found
Was blind, but now I see

[Verse 2]
'Twas grace that taught my heart to fear
And grace my fears relieved

How precious did that grace appear
The hour I first believed

[Verse 3]
When we've been there ten thousand years
Bright shining as the sun

We've no less days to sing God's praise
Than when we first begun`

function newTimer(fields: Partial<Timer> = {}): Timer {
  const durationMs = fields.durationMs ?? 5 * 60_000
  return {
    id: randomUUID(),
    name: 'Timer',
    kind: 'countdown',
    durationMs,
    targetTime: '10:00',
    warnSec: 60,
    running: false,
    anchor: 0,
    valueMs: fields.kind === 'elapsed' ? 0 : durationMs,
    ...fields
  }
}

/** Stopped timer back at its start value. */
const resetTimer = (t: Timer): Timer => ({ ...t, running: false, anchor: 0, valueMs: t.kind === 'countdown' ? t.durationMs : 0 })

function reduceTimer(t: Timer, action: Action, now: number): Timer {
  switch (action.type) {
    case 'updateTimer': {
      const next = { ...t, ...action.patch }
      const shapeChanged = action.patch.kind !== undefined || action.patch.durationMs !== undefined
      return shapeChanged && !t.running ? resetTimer(next) : next
    }
    case 'startTimer':
      if (t.running || t.kind === 'toTime') return t
      return { ...t, running: true, anchor: t.kind === 'countdown' ? now + t.valueMs : now - t.valueMs }
    case 'pauseTimer':
      if (!t.running) return t
      return { ...t, running: false, valueMs: t.kind === 'countdown' ? t.anchor - now : now - t.anchor }
    case 'resetTimer':
      return resetTimer(t)
    case 'adjustTimer': {
      // +1 min always means "more time on the clock" for countdowns, "more time counted" for count-ups.
      const d = action.deltaMs
      if (t.kind === 'countdown') return t.running ? { ...t, anchor: t.anchor + d } : { ...t, valueMs: t.valueMs + d }
      if (t.kind === 'elapsed') return t.running ? { ...t, anchor: t.anchor - d } : { ...t, valueMs: Math.max(0, t.valueMs + d) }
      return t
    }
    default:
      return t
  }
}

export const DEFAULT_THEME: Theme = {
  fontFamily: 'Segoe UI, Arial, sans-serif',
  fontSize: 96,
  color: '#ffffff',
  align: 'center',
  valign: 'middle',
  shadow: true,
  uppercase: false,
  margin: 120,
  transition: 'fade',
  transitionMs: 250,
  footerSize: 40
}

export const DEFAULT_LOWER_THIRD: LowerThird = {
  visible: true,
  content: 'scripture',
  showReference: true,
  align: 'left',
  barStyle: 'solid',
  barColor: '#0b1f3a',
  barColor2: '#000000',
  barAngle: 90,
  barOpacity: 0.88,
  accentColor: '#f5b301',
  textColor: '#ffffff',
  fontFamily: 'Segoe UI, Arial, sans-serif',
  fontSize: 46,
  height: 190,
  width: 1680,
  bottom: 70
}

/** Older shows saved `ndi.alpha` (transparent audience NDI); it's now `audienceKey`, starting off so the background is sent. */
const withoutOldAlpha = <T extends object>(ndi: T | undefined): Partial<T> => {
  if (!ndi) return {}
  const { alpha: _old, ...rest } = ndi as T & { alpha?: unknown }
  return rest as Partial<T>
}

const newPin = (): string => String(randomInt(0, 10000)).padStart(4, '0')

export function defaultState(): ShowState {
  const sermon = newTimer({ name: 'Sermon', durationMs: 30 * 60_000, warnSec: 5 * 60 })
  return {
    items: [{ id: randomUUID(), title: 'Welcome', text: WELCOME, kind: 'text' }],
    library: [{ id: randomUUID(), title: 'Amazing Grace', text: AMAZING_GRACE, kind: 'song', footer: 'John Newton · Public domain', arrangement: '' }],
    serviceFile: null,
    media: [],
    live: { itemId: null, slideIndex: 0 },
    textCleared: false,
    backgroundCleared: false,
    black: false,
    background: { kind: 'color', color: '#101820' },
    bgVideo: { loop: true, muted: true, volume: 1, playback: { playing: true, anchor: 0, positionMs: 0 } },
    theme: DEFAULT_THEME,
    themePresets: [
      { id: 'default', name: 'Standard', theme: DEFAULT_THEME },
      {
        id: 'lower-third',
        name: 'Lower third (livestream)',
        theme: { ...DEFAULT_THEME, fontSize: 64, valign: 'bottom', margin: 80, align: 'center', shadow: true }
      }
    ],
    stageMessage: '',
    stageMessageFull: false,
    stageTimerFull: false,
    stageLayout: DEFAULT_STAGE_LAYOUT,
    timers: [sermon, newTimer({ name: 'Service starts', kind: 'toTime', targetTime: '10:00', warnSec: 5 * 60 })],
    stageTimerId: sermon.id,
    led: { width: 1920, height: 1080, fit: 'cover', loop: true, muted: false, volume: 1, live: null },
    lowerThird: DEFAULT_LOWER_THIRD,
    outputs: { audience: { kind: 'window' }, stage: { kind: 'window' }, led: { kind: 'off' }, lower: { kind: 'off' } },
    lan: { enabled: false, port: 4316, pin: newPin() },
    ndi: {
      send: { audience: false, stage: false, led: false, lower: false },
      audienceKey: false,
      sound: { audience: false, led: false },
      volume: { audience: 1, led: 1 }
    },
    listen: { enabled: false, autoLive: false, deviceId: '', deviceLabel: '' },
    onboarded: false,
    displays: [],
    lanUrls: [],
    lanStatus: '',
    ndiSources: [],
    ndiStatus: '',
    listenStatus: '',
    heard: [],
    received: []
  }
}

/** A copy is an ordinary item: only the original stays the Bible/Songs tab's reusable live item. */
const copyItem = ({ bibleLive: _b, songLive: _s, ...item }: Item): Item => ({ ...item, id: randomUUID() })

/**
 * Put something live from the Bible or Songs tab, EasyWorship style: one reusable item per tab
 * (marked by `flag`) is replaced each time, so the service list doesn't fill up.
 */
function showQuick(state: ShowState, flag: 'bibleLive' | 'songLive', item: Omit<Item, 'id'>, slideIndex = 0): ShowState {
  const fields: Omit<Item, 'id'> = { ...item, bibleLive: undefined, songLive: undefined, [flag]: true }
  const existing = state.items.find((i) => i[flag])
  let items: Item[]
  let id: string
  if (existing) {
    id = existing.id
    items = state.items.map((i) => (i.id === id ? { ...fields, id } : i))
  } else {
    id = randomUUID()
    const livePos = state.items.findIndex((i) => i.id === state.live.itemId)
    const at = livePos >= 0 ? livePos + 1 : state.items.length
    items = [...state.items.slice(0, at), { ...fields, id }, ...state.items.slice(at)]
  }
  return { ...state, items, live: { itemId: id, slideIndex: Math.max(0, slideIndex) }, textCleared: false }
}

/** Pure-ish reducer (reads the clock for timers and video): returns the next state for an action. */
export function reduce(state: ShowState, action: Action): ShowState {
  switch (action.type) {
    case 'addItem': {
      const item: Item = { ...action.item, id: randomUUID() }
      const livePos = state.items.findIndex((i) => i.id === state.live.itemId)
      const at = action.afterLive && livePos >= 0 ? livePos + 1 : state.items.length
      const items = [...state.items.slice(0, at), item, ...state.items.slice(at)]
      return action.goLive
        ? { ...state, items, live: { itemId: item.id, slideIndex: 0 }, textCleared: false }
        : { ...state, items }
    }
    case 'showScripture':
      return showQuick(state, 'bibleLive', { ...action.item, kind: 'scripture' }, action.slideIndex)
    case 'showSong':
      return showQuick(state, 'songLive', { ...action.item, kind: 'song' }, action.slideIndex)
    case 'updateItem': {
      const items = state.items.map((i) => (i.id === action.id ? { ...i, ...action.patch } : i))
      const next = { ...state, items }
      // Keep the live slide index valid if the live item got shorter.
      if (state.live.itemId === action.id) {
        const count = slidesOf(items.find((i) => i.id === action.id)!).length
        next.live = { itemId: action.id, slideIndex: Math.min(state.live.slideIndex, Math.max(0, count - 1)) }
      }
      return next
    }
    case 'deleteItem': {
      const live = state.live.itemId === action.id ? { itemId: null, slideIndex: 0 } : state.live
      return { ...state, items: state.items.filter((i) => i.id !== action.id), live }
    }
    case 'moveItem': {
      const from = state.items.findIndex((i) => i.id === action.id)
      const to = from + action.delta
      if (from < 0 || to < 0 || to >= state.items.length) return state
      const items = [...state.items]
      const [moved] = items.splice(from, 1)
      items.splice(to, 0, moved)
      return { ...state, items }
    }
    case 'newService':
      return { ...state, items: [], live: { itemId: null, slideIndex: 0 }, serviceFile: null }
    case 'saveToLibrary': {
      const item = state.items.find((i) => i.id === action.id)
      if (!item) return state
      const existing = state.library.find((l) => l.title === item.title && (l.kind ?? 'text') === (item.kind ?? 'text'))
      const library = existing
        ? state.library.map((l) => (l === existing ? { ...copyItem(item), id: l.id } : l))
        : [...state.library, copyItem(item)]
      return { ...state, library: library.sort((a, b) => a.title.localeCompare(b.title)) }
    }
    case 'addFromLibrary': {
      const item = state.library.find((l) => l.id === action.id)
      return item ? { ...state, items: [...state.items, copyItem(item)] } : state
    }
    case 'updateLibraryItem':
      return { ...state, library: state.library.map((l) => (l.id === action.id ? { ...l, ...action.patch } : l)) }
    case 'deleteLibraryItem':
      return { ...state, library: state.library.filter((l) => l.id !== action.id) }
    case 'goLive':
      return { ...state, live: { itemId: action.itemId, slideIndex: action.slideIndex }, textCleared: false }
    case 'showPresentation': {
      const source = state.library.find((l) => l.id === action.libraryId)
      if (!source) return state
      let item = state.items.find((i) => i.sourceId === source.id)
      let items = state.items
      if (!item) {
        item = { ...copyItem(source), sourceId: source.id }
        items = [...items, item]
      }
      return { ...state, items, live: { itemId: item.id, slideIndex: action.slideIndex }, textCleared: false }
    }
    case 'next':
    case 'prev': {
      const cur = currentSlide(state)
      if (!cur) {
        // Nothing live yet: "next" starts the first item.
        const first = state.items.find((i) => slidesOf(i).length > 0)
        return action.type === 'next' && first
          ? { ...state, live: { itemId: first.id, slideIndex: 0 }, textCleared: false }
          : state
      }
      const target = action.type === 'next' ? slideAfter(state, cur) : slideBefore(state, cur)
      if (!target) return state
      return { ...state, live: { itemId: target.item.id, slideIndex: target.index }, textCleared: false }
    }
    case 'clearText':
      return { ...state, textCleared: true }
    case 'clearBackground':
      return { ...state, backgroundCleared: true }
    case 'clearAll':
      return { ...state, textCleared: true, backgroundCleared: true }
    case 'toggleBlack':
      return { ...state, black: !state.black }
    case 'setBackground': {
      const bgVideo =
        action.background.kind === 'video'
          ? {
              ...state.bgVideo,
              muted: action.sound === undefined ? state.bgVideo.muted : !action.sound,
              playback: { playing: true, anchor: Date.now(), positionMs: 0 }
            }
          : state.bgVideo
      return { ...state, background: action.background, backgroundCleared: false, bgVideo }
    }
    case 'bgVideo': {
      const p = state.bgVideo.playback
      const now = Date.now()
      const playback =
        action.command === 'restart'
          ? { ...p, anchor: now, positionMs: 0 }
          : action.command === 'play'
            ? p.playing
              ? p
              : { playing: true, anchor: now - p.positionMs, positionMs: p.positionMs }
            : p.playing
              ? { playing: false, anchor: p.anchor, positionMs: now - p.anchor }
              : p
      return { ...state, bgVideo: { ...state.bgVideo, playback } }
    }
    case 'bgVideoSettings':
      return { ...state, bgVideo: { ...state.bgVideo, ...action.patch } }
    case 'removeMedia': {
      const bg = state.background
      const background = (bg.kind === 'image' || bg.kind === 'video') && bg.mediaId === action.id ? defaultState().background : bg
      const led = state.led.live?.mediaId === action.id ? { ...state.led, live: null } : state.led
      return { ...state, media: state.media.filter((m) => m.id !== action.id), background, led }
    }
    case 'setTheme':
      return { ...state, theme: { ...state.theme, ...action.theme } }
    case 'saveThemePreset': {
      const name = action.name.trim()
      if (!name) return state
      const existing = state.themePresets.find((p) => p.name === name)
      const themePresets = existing
        ? state.themePresets.map((p) => (p === existing ? { ...p, theme: state.theme } : p))
        : [...state.themePresets, { id: randomUUID(), name, theme: state.theme }]
      return { ...state, themePresets }
    }
    case 'applyThemePreset': {
      const preset = state.themePresets.find((p) => p.id === action.id)
      return preset ? { ...state, theme: { ...DEFAULT_THEME, ...preset.theme } } : state
    }
    case 'deleteThemePreset':
      return { ...state, themePresets: state.themePresets.filter((p) => p.id !== action.id) }
    case 'setStageMessage':
      return { ...state, stageMessage: action.message }
    case 'setStageMessageFull':
      return { ...state, stageMessageFull: action.full }
    case 'setStageTimerFull':
      return { ...state, stageTimerFull: action.full }
    case 'setStageLayout':
      return { ...state, stageLayout: action.blocks }
    case 'addTimer': {
      const timer = newTimer({ name: `Timer ${state.timers.length + 1}` })
      return { ...state, timers: [...state.timers, timer], stageTimerId: state.stageTimerId ?? timer.id }
    }
    case 'deleteTimer':
      return {
        ...state,
        timers: state.timers.filter((t) => t.id !== action.id),
        stageTimerId: state.stageTimerId === action.id ? null : state.stageTimerId
      }
    case 'setStageTimer':
      return { ...state, stageTimerId: action.id }
    case 'updateTimer':
    case 'startTimer':
    case 'pauseTimer':
    case 'resetTimer':
    case 'adjustTimer': {
      const now = Date.now()
      return { ...state, timers: state.timers.map((t) => (t.id === action.id ? reduceTimer(t, action, now) : t)) }
    }
    case 'setOutput':
      return { ...state, outputs: { ...state.outputs, [action.output]: action.mode } }
    case 'ledShow': {
      if (!state.media.some((m) => m.id === action.mediaId)) return state
      return { ...state, led: { ...state.led, ndiSource: null, live: { mediaId: action.mediaId, playing: true, anchor: Date.now(), positionMs: 0 } } }
    }
    case 'ledPlay': {
      const live = state.led.live
      if (!live || live.playing) return state
      return { ...state, led: { ...state.led, live: { ...live, playing: true, anchor: Date.now() - live.positionMs } } }
    }
    case 'ledPause': {
      const live = state.led.live
      if (!live || !live.playing) return state
      return { ...state, led: { ...state.led, live: { ...live, playing: false, positionMs: Date.now() - live.anchor } } }
    }
    case 'ledRestart': {
      const live = state.led.live
      if (!live) return state
      return { ...state, led: { ...state.led, live: { ...live, anchor: Date.now(), positionMs: 0 } } }
    }
    case 'ledShowNdi':
      if (typeof action.source !== 'string' || !action.source) return state
      return { ...state, led: { ...state.led, live: null, ndiSource: action.source } }
    case 'ledClear':
      return { ...state, led: { ...state.led, live: null, ndiSource: null } }
    case 'ledSettings': {
      const patch = { ...action.patch }
      if (patch.width !== undefined) patch.width = Math.min(16384, Math.max(64, Math.round(patch.width)))
      if (patch.height !== undefined) patch.height = Math.min(16384, Math.max(64, Math.round(patch.height)))
      if (patch.volume !== undefined) patch.volume = Math.min(1, Math.max(0, patch.volume))
      return { ...state, led: { ...state.led, ...patch } }
    }
    case 'lowerThird': {
      const patch = { ...action.patch }
      if (patch.barOpacity !== undefined) patch.barOpacity = Math.min(1, Math.max(0, patch.barOpacity))
      if (patch.width !== undefined) patch.width = Math.min(1920, Math.max(400, Math.round(patch.width)))
      if (patch.height !== undefined) patch.height = Math.min(600, Math.max(60, Math.round(patch.height)))
      if (patch.bottom !== undefined) patch.bottom = Math.min(800, Math.max(0, Math.round(patch.bottom)))
      return { ...state, lowerThird: { ...state.lowerThird, ...patch } }
    }
    case 'lanSettings': {
      const patch = { ...action.patch }
      if (patch.port !== undefined) patch.port = Math.min(65535, Math.max(1024, Math.round(patch.port)))
      if (patch.pin !== undefined) patch.pin = patch.pin === 'new' ? newPin() : patch.pin.replace(/\D/g, '').slice(0, 8) || state.lan.pin
      return { ...state, lan: { ...state.lan, ...patch } }
    }
    case 'listenSettings':
      return { ...state, listen: { ...state.listen, ...action.patch } }
    case 'clearHeard':
      return { ...state, heard: [] }
    case 'onboarded':
      return { ...state, onboarded: !!action.done }
    case 'ndiSettings':
      return {
        ...state,
        ndi: {
          ...state.ndi,
          ...action.patch,
          send: { ...state.ndi.send, ...action.patch.send },
          sound: { ...state.ndi.sound, ...action.patch.sound },
          volume: { ...state.ndi.volume, ...action.patch.volume }
        }
      }
    default:
      return state
  }
}

type Listener = (state: ShowState) => void

/** Holds the authoritative show state in the main process and saves it to disk. */
export class StateStore {
  private state: ShowState
  private listeners: Listener[] = []
  private saveTimer: NodeJS.Timeout | null = null
  private readonly file = join(app.getPath('userData'), 'show.json')

  constructor() {
    this.state = this.load()
  }

  get(): ShowState {
    return this.state
  }

  dispatch(action: Action): void {
    this.set(reduce(this.state, action))
  }

  /** Replace state directly (for things that aren't user actions: display changes, imports, network status…). */
  set(next: ShowState): void {
    if (next === this.state) return
    this.state = next
    for (const l of this.listeners) l(next)
    this.scheduleSave()
  }

  patch(fields: Partial<ShowState>): void {
    this.set({ ...this.state, ...fields })
  }

  subscribe(l: Listener): void {
    this.listeners.push(l)
  }

  /** Merge a saved show (or service file contents) over the defaults, tolerating missing or older fields. */
  static hydrate(saved: Partial<ShowState>): ShowState {
    const base = defaultState()
    return {
      ...base,
      ...saved,
      theme: { ...base.theme, ...saved.theme },
      themePresets: saved.themePresets?.length ? saved.themePresets : base.themePresets,
      outputs: { ...base.outputs, ...saved.outputs },
      // Files saved before videos were supported are all images.
      media: (saved.media ?? []).map((m) => ({ ...m, kind: m.kind ?? 'image' })),
      items: (saved.items ?? base.items).map((i) => ({ ...i, kind: i.kind ?? 'text' })),
      library: saved.library ?? base.library,
      bgVideo: { ...base.bgVideo, ...saved.bgVideo },
      stageLayout: saved.stageLayout?.length ? saved.stageLayout : base.stageLayout,
      led: { ...base.led, ...saved.led, live: null, ndiSource: null },
      lowerThird: { ...base.lowerThird, ...saved.lowerThird },
      lan: { ...base.lan, ...saved.lan },
      ndi: {
        ...base.ndi,
        ...withoutOldAlpha(saved.ndi),
        send: { ...base.ndi.send, ...saved.ndi?.send },
        sound: { ...base.ndi.sound, ...saved.ndi?.sound },
        volume: { ...base.ndi.volume, ...saved.ndi?.volume }
      },
      listen: { ...base.listen, ...saved.listen, enabled: false },
      // Start every session safe: nothing live, not black.
      live: base.live,
      textCleared: false,
      backgroundCleared: false,
      black: false,
      stageMessage: '',
      displays: [],
      lanUrls: [],
      lanStatus: '',
      ndiSources: [],
      ndiStatus: '',
      listenStatus: '',
      heard: [],
    received: []
    }
  }

  /**
   * The show lives in the database (kv "show"), with "show.bak" holding the last copy that loaded
   * cleanly. The first time, an older show.json is moved in and renamed to show.json.migrated.
   */
  private load(): ShowState {
    for (const key of ['show', 'show.bak']) {
      const json = kvGet(key)
      if (!json) continue
      try {
        const state = StateStore.hydrate(JSON.parse(json) as Partial<ShowState>)
        if (key === 'show') kvSet('show.bak', json) // last good copy
        return state
      } catch {
        // damaged: try the backup
      }
    }
    for (const file of [this.file, this.file + '.bak']) {
      try {
        const json = readFileSync(file, 'utf8')
        const state = StateStore.hydrate(JSON.parse(json) as Partial<ShowState>)
        kvSet('show', json)
        kvSet('show.bak', json)
        if (existsSync(this.file)) renameSync(this.file, this.file + '.migrated')
        return state
      } catch {
        // try the next one
      }
    }
    return defaultState()
  }

  private scheduleSave(): void {
    if (this.saveTimer) clearTimeout(this.saveTimer)
    this.saveTimer = setTimeout(() => this.saveNow(), 500)
  }

  saveNow(): void {
    if (this.saveTimer) clearTimeout(this.saveTimer)
    this.saveTimer = null
    const persisted: Record<string, unknown> = { ...this.state }
    for (const key of RUNTIME_KEYS) delete persisted[key]
    kvSet('show', JSON.stringify(persisted)) // one SQLite write: all-or-nothing, so a crash can't corrupt the show
  }
}
