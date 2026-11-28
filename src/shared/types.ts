// Types shared by the main process, preload and every renderer window.

export type OutputName = 'audience' | 'stage' | 'led' | 'lower'

export const OUTPUT_NAMES: OutputName[] = ['audience', 'stage', 'led', 'lower']

export const OUTPUT_LABELS: Record<OutputName, string> = {
  audience: 'Audience',
  stage: 'Stage display',
  led: 'LED wall',
  lower: 'Lower third'
}

/** Name each output gets as an NDI source. */
export const NDI_NAMES: Record<OutputName, string> = {
  audience: 'SimPresenter - Audience',
  stage: 'SimPresenter - Stage',
  led: 'SimPresenter - LED',
  lower: 'SimPresenter - Lower Third'
}

/** Broadcast-style lower third for livestreams: the live slide in a bar on a transparent background. */
export interface LowerThird {
  /** Master on/off, so it can be taken off the stream without touching the projector. */
  visible: boolean
  /** Only scripture, or any slide with text (songs, announcements…). */
  content: 'scripture' | 'all'
  showReference: boolean
  align: 'left' | 'center'
  /** A plain bar, a gradient bar, or no bar at all (just the text, with a shadow so it reads over the picture). */
  barStyle: 'solid' | 'gradient' | 'none'
  barColor: string
  /** Second gradient colour; 'fade' angle fades barColor out to nothing instead. */
  barColor2: string
  barAngle: number | 'fade'
  barOpacity: number // 0..1
  accentColor: string
  textColor: string
  fontFamily: string
  /** Largest text size; long verses shrink to fit the bar. */
  fontSize: number
  /** Bar size and position in px on the 1920×1080 frame. */
  height: number
  width: number
  bottom: number
}

/** Where an output is shown: not at all, in a normal window (handy with one monitor), or fullscreen on a display. */
export type OutputMode = { kind: 'off' } | { kind: 'window' } | { kind: 'display'; displayId: number }

export interface DisplayInfo {
  id: number
  label: string
  width: number
  height: number
  primary: boolean
}

// ---------------------------------------------------------------- items & slides

/**
 * - text: plain slides, blank line between slides
 * - song: like text, plus `[Verse 1]`-style section headings and an optional arrangement
 * - scripture: generated from the Bible; `footer` holds the reference
 * - images: one slide per image (imported pictures or PowerPoint slides)
 */
export type ItemKind = 'text' | 'song' | 'scripture' | 'images'

export interface Item {
  id: string
  title: string
  text: string
  kind?: ItemKind
  /** Small line under the slide text, e.g. "John 3:16-18 (KJV)" or song credits. */
  footer?: string
  /** Song section order, e.g. "V1 C V2 C B C". Empty = sections in written order. */
  arrangement?: string
  /** Media ids, for kind 'images'. */
  images?: string[]
  /** Speaker notes per slide (imported PowerPoints), for the presenter view and the stage display. */
  notes?: string[]
  /** The Bible tab's live scripture: Go live reuses this one item instead of adding a new one each time. */
  bibleLive?: boolean
  /** The Songs tab's live song, reused the same way. */
  songLive?: boolean
  /** A presentation put on screen from the Presentations tab: the Library item it came from (it's added to the service once). */
  sourceId?: string
  /** Song database id this item came from (to mark it live in the Songs tab). */
  songId?: string
}

export interface Slide {
  text: string
  /** Section name for songs ("Chorus"), shown on slide cards. */
  label?: string
  /** Media id of a full-screen picture, for image slides. */
  image?: string
  /** Speaker notes (imported presentations). */
  notes?: string
}

// ---------------------------------------------------------------- media

export type MediaKind = 'image' | 'video'

export interface MediaFile {
  id: string
  name: string
  path: string
  kind: MediaKind
  /** Internal files (e.g. exported PowerPoint slides) that don't appear in the media libraries. */
  hidden?: boolean
}

/**
 * Video position stored as an anchor (the moment position 0 played), so every window
 * plays in step without the main process streaming ticks.
 */
export interface Playback {
  playing: boolean
  /** While playing: epoch ms when position 0 was (would have been) shown. */
  anchor: number
  /** While paused: position in ms. */
  positionMs: number
}

export interface LedPlayback extends Playback {
  mediaId: string
}

export interface LedWall {
  /** The wall's pixel size, e.g. 3840×1080. Content is laid out at this size and scaled to the window. */
  width: number
  height: number
  fit: 'cover' | 'contain' | 'fill'
  loop: boolean
  muted: boolean
  volume: number // 0..1
  live: LedPlayback | null
  /** An NDI source from another app shown on the wall instead of a picture or video. */
  ndiSource?: string | null
  /** Show the live slide's text (scripture, songs) over the wall's picture, like the audience screen. */
  showText?: boolean
}

/** A plain colour, or a gradient from `color` to `color2` (angle in degrees; 'radial' glows out from the middle). */
export type ColorBackground = { kind: 'color'; color: string; color2?: string; angle?: number | 'radial' }

/** CSS `background` for a colour background. */
export function colorCss(bg: Pick<ColorBackground, 'color' | 'color2' | 'angle'>): string {
  if (!bg.color2) return bg.color
  if (bg.angle === 'radial') return `radial-gradient(circle at center, ${bg.color}, ${bg.color2})`
  return `linear-gradient(${bg.angle ?? 180}deg, ${bg.color}, ${bg.color2})`
}

export type Background =
  | ColorBackground
  | { kind: 'image'; mediaId: string }
  | { kind: 'video'; mediaId: string }
  | { kind: 'camera'; deviceId: string; label: string }
  | { kind: 'ndi'; source: string }

export interface BackgroundVideo {
  loop: boolean
  muted: boolean
  volume: number
  playback: Playback
}

// ---------------------------------------------------------------- look

export type Transition = 'cut' | 'fade' | 'zoom' | 'slide'

export interface Theme {
  fontFamily: string
  fontSize: number // px at 1920x1080
  color: string
  align: 'left' | 'center' | 'right'
  /** Vertical position: 'bottom' makes a lower third (handy for livestream scripture). */
  valign: 'top' | 'middle' | 'bottom'
  shadow: boolean
  uppercase: boolean
  margin: number // px at 1920x1080
  transition: Transition
  transitionMs: number
  footerSize: number
}

export interface ThemePreset {
  id: string
  name: string
  theme: Theme
}

export type StageBlockType = 'clock' | 'timer' | 'current' | 'next' | 'message' | 'title' | 'status' | 'videoTime' | 'notes'

/** A box on the stage display. Position and size are fractions of the screen (0..1). */
export interface StageBlock {
  id: string
  type: StageBlockType
  x: number
  y: number
  w: number
  h: number
}

// ---------------------------------------------------------------- timers

export type TimerKind = 'countdown' | 'toTime' | 'elapsed'

export interface Timer {
  id: string
  name: string
  kind: TimerKind
  /** Countdown length. */
  durationMs: number
  /** 'HH:MM' for countdown-to-time-of-day. */
  targetTime: string
  /** Turn yellow this many seconds before zero. */
  warnSec: number
  running: boolean
  /** While running: end time (countdown) or start time (elapsed), epoch ms. */
  anchor: number
  /** While stopped: time left (countdown) or time passed (elapsed). */
  valueMs: number
}

// ---------------------------------------------------------------- network & NDI

export interface LanSettings {
  enabled: boolean
  port: number
  /** Needed by the phone remote to control the show. Viewing the stage display needs no PIN. */
  pin: string
}

export interface NdiSettings {
  /** Send these outputs as NDI sources ("SimPresenter - Audience", …). */
  send: Record<OutputName, boolean>
  /**
   * Send the audience output as text only on a transparent picture (key + fill for vMix/OBS) instead of with its background.
   * (Was called "alpha"; renamed so older saved shows start out sending the background.)
   */
  audienceKey: boolean
  /** Play the sound of the NDI source shown on each screen (off by default: the sound desk often has it already). */
  sound: { audience: boolean; led: boolean }
  /** 0..1 */
  volume: { audience: number; led: number }
}

// ---------------------------------------------------------------- show state

export interface ShowState {
  /** The service (playlist) being run. */
  items: Item[]
  /** Saved songs and other reusable items. */
  library: Item[]
  /** Path of the service file this service was opened from / saved to. */
  serviceFile: string | null
  media: MediaFile[]
  live: { itemId: string | null; slideIndex: number }
  textCleared: boolean
  backgroundCleared: boolean
  black: boolean
  background: Background
  bgVideo: BackgroundVideo
  theme: Theme
  themePresets: ThemePreset[]
  stageMessage: string
  /** Show the stage message over the whole stage display instead of in its box. */
  stageMessageFull: boolean
  /** Show the stage timer over the whole stage display instead of in its box. */
  stageTimerFull: boolean
  stageLayout: StageBlock[]
  timers: Timer[]
  /** The timer shown on the stage display and used by `{timer}` in messages. */
  stageTimerId: string | null
  led: LedWall
  lowerThird: LowerThird
  outputs: Record<OutputName, OutputMode>
  lan: LanSettings
  ndi: NdiSettings
  listen: ListenSettings

  // Runtime only (never saved):
  displays: DisplayInfo[]
  lanUrls: string[]
  lanStatus: string
  ndiSources: string[]
  ndiStatus: string
  /** "listening", or why listening stopped; empty when off. */
  listenStatus: string
  /** Bible references heard while listening, newest first. */
  heard: HeardVerse[]
  /** The welcome tour has been finished or skipped (it opens by itself until then; Settings can show it again). */
  onboarded: boolean
  /** Files sent from phones (the /upload page) since the app started, newest first. */
  received: ReceivedFile[]
}

/** A file sent from a phone. Pictures and videos join the media library, presentations the Presentations tab. */
export interface ReceivedFile {
  id: string
  name: string
  kind: 'image' | 'video' | 'presentation' | 'other'
  size: number
  at: number
  status: 'saved' | 'importing' | 'imported' | 'failed'
  /** What went wrong, for 'failed'. */
  note?: string
  /** Its media-library id, for pictures and videos. */
  mediaId?: string
  /** Where it was saved on this computer (never sent to network pages). */
  path: string
}

export const RUNTIME_KEYS = ['displays', 'lanUrls', 'lanStatus', 'ndiSources', 'ndiStatus', 'listenStatus', 'heard', 'received'] as const

/** Listening to the preacher for Bible references (an offline speech model on this computer). */
export interface ListenSettings {
  /** Listening now. Always off when the app starts, so the microphone never turns on by itself. */
  enabled: boolean
  /** Put a clearly heard verse live straight away, instead of waiting for the operator to click it. */
  autoLive: boolean
  /** Sound input to listen to (a browser device id); empty = the Windows default recording device. */
  deviceId: string
  /** Its name, to show while the device is unplugged. */
  deviceLabel: string
}

export interface HeardVerse {
  id: string
  /** English reference, e.g. "John 3:16-18" or "Psalms 23". */
  label: string
  /** Epoch ms. */
  at: number
  confidence: number
  /** Heard clearly, with a verse number: safe to put live automatically. */
  sure: boolean
}

export type ItemPatch = Partial<Pick<Item, 'title' | 'text' | 'footer' | 'arrangement' | 'kind'>>

export type Action =
  | { type: 'addItem'; item: Omit<Item, 'id'>; goLive?: boolean; afterLive?: boolean }
  /** Put scripture live from the Bible tab, reusing the one live-scripture item (EasyWorship style). */
  | { type: 'showScripture'; item: Omit<Item, 'id'>; slideIndex?: number }
  /** Put a song live from the Songs tab, reusing the one live-song item. */
  | { type: 'showSong'; item: Omit<Item, 'id'>; slideIndex?: number }
  | { type: 'updateItem'; id: string; patch: ItemPatch }
  | { type: 'deleteItem'; id: string }
  | { type: 'moveItem'; id: string; delta: number }
  | { type: 'newService' }
  | { type: 'saveToLibrary'; id: string }
  | { type: 'addFromLibrary'; id: string }
  | { type: 'updateLibraryItem'; id: string; patch: ItemPatch }
  | { type: 'deleteLibraryItem'; id: string }
  | { type: 'goLive'; itemId: string; slideIndex: number }
  /** Put a Library presentation's slide on screen, adding the presentation to the service the first time. */
  | { type: 'showPresentation'; libraryId: string; slideIndex: number }
  | { type: 'next' }
  | { type: 'prev' }
  | { type: 'clearText' }
  | { type: 'clearBackground' }
  | { type: 'clearAll' }
  | { type: 'toggleBlack' }
  /** `sound` sets whether a background video plays its audio (videos sent as content usually should). */
  | { type: 'setBackground'; background: Background; sound?: boolean }
  | { type: 'bgVideo'; command: 'play' | 'pause' | 'restart' }
  | { type: 'bgVideoSettings'; patch: Partial<Pick<BackgroundVideo, 'loop' | 'muted' | 'volume'>> }
  | { type: 'removeMedia'; id: string }
  | { type: 'setTheme'; theme: Partial<Theme> }
  | { type: 'saveThemePreset'; name: string }
  | { type: 'applyThemePreset'; id: string }
  | { type: 'deleteThemePreset'; id: string }
  | { type: 'setStageMessage'; message: string }
  | { type: 'setStageMessageFull'; full: boolean }
  | { type: 'setStageTimerFull'; full: boolean }
  | { type: 'setStageLayout'; blocks: StageBlock[] }
  | { type: 'addTimer' }
  | { type: 'updateTimer'; id: string; patch: Partial<Pick<Timer, 'name' | 'kind' | 'durationMs' | 'targetTime' | 'warnSec'>> }
  | { type: 'deleteTimer'; id: string }
  | { type: 'startTimer'; id: string }
  | { type: 'pauseTimer'; id: string }
  | { type: 'resetTimer'; id: string }
  | { type: 'adjustTimer'; id: string; deltaMs: number }
  | { type: 'setStageTimer'; id: string | null }
  | { type: 'setOutput'; output: OutputName; mode: OutputMode }
  | { type: 'ledShow'; mediaId: string }
  | { type: 'ledPlay' }
  | { type: 'ledPause' }
  | { type: 'ledRestart' }
  | { type: 'ledClear' }
  | { type: 'ledShowNdi'; source: string }
  | { type: 'ledSettings'; patch: Partial<Omit<LedWall, 'live' | 'ndiSource'>> }
  | { type: 'lowerThird'; patch: Partial<LowerThird> }
  | { type: 'lanSettings'; patch: Partial<LanSettings> }
  | { type: 'ndiSettings'; patch: Partial<NdiSettings> }
  | { type: 'listenSettings'; patch: Partial<ListenSettings> }
  | { type: 'clearHeard' }
  | { type: 'onboarded'; done: boolean }

/** Actions the phone remote may send (it can run the show but not edit or delete anything). */
export const REMOTE_ACTIONS: Action['type'][] = [
  'goLive',
  'next',
  'prev',
  'clearText',
  'clearBackground',
  'clearAll',
  'toggleBlack',
  'setStageMessage',
  'setStageMessageFull',
  'setStageTimerFull',
  'startTimer',
  'pauseTimer',
  'resetTimer',
  'adjustTimer',
  'setStageTimer',
  'ledShow',
  'ledPlay',
  'ledPause',
  'ledClear',
  'bgVideo',
  'lowerThird'
]

// ---------------------------------------------------------------- bible

export interface BibleTranslation {
  id: string
  name: string
}

export interface Verse {
  book: number // 1-66
  chapter: number
  verse: number
  text: string
}

export interface PassageResult {
  /** e.g. "John 3:16-18" */
  reference: string
  translation: string
  verses: Verse[]
}

export interface DataStats {
  path: string
  sizeBytes: number
  songs: number
  translations: { id: string; name: string; verses: number }[]
}

/** A song database search result. */
export interface SongHit {
  id: string
  title: string
  /** Search key like "PTH12", when the title starts with one. */
  code?: string
  /** First line of the lyrics. */
  preview: string
}

export interface SearchResult {
  reference: string
  verse: Verse
}

// ---------------------------------------------------------------- preload API

/** API exposed to renderer windows by the preload script (or the LAN shim) as `window.stage`. */
export interface StageApi {
  getState(): Promise<ShowState>
  onState(cb: (state: ShowState) => void): () => void
  dispatch(action: Action): void
  /** Opens a file picker and adds the chosen files to the media library. */
  importMedia(kinds: MediaKind[]): Promise<void>
  /**
   * Adds files dropped from Explorer to the media library (images and videos; anything else is skipped).
   * Returns a short note on what was skipped, or '' when everything was added.
   */
  addMediaFiles(files: File[]): Promise<string>
  identifyDisplays(): void
  /** Service files. Return an error message, or null on success / cancel. */
  openService(): Promise<string | null>
  saveService(saveAs: boolean): Promise<string | null>
  /** Pick images or a PowerPoint file and add them to the service as an image item. */
  importSlides(kind: 'images' | 'powerpoint'): Promise<string | null>
  /** Import presentation files dropped from Explorer. Returns an error message, or null. */
  importPresentationFiles(files: File[]): Promise<string | null>
  bibleTranslations(): Promise<BibleTranslation[]>
  bibleLookup(reference: string, translation: string): Promise<PassageResult | string>
  bibleSearch(query: string, translation: string): Promise<SearchResult[]>
  importBible(): Promise<string | null>
  /** Song database (EasyWorship imports): search like EasyWorship, then load a song. */
  songSearch(query: string): Promise<SongHit[]>
  songGet(id: string): Promise<Item | null>
  songCount(): Promise<number>
  /** Add a new song (no id) or save changes to one; returns its id or an error message. */
  songSave(song: { id?: string; title: string; text: string; footer?: string }): Promise<{ id: string } | { error: string }>
  songDelete(id: string): Promise<boolean>
  /** Pick an EasyWorship profile folder and import its songs (and a Twi Bible if present). Returns a message. */
  importEasyWorship(): Promise<string | null>
  /** The SQLite database: what's in it, a backup copy, and where it lives. */
  dataStats(): Promise<DataStats>
  backupData(): Promise<string | null>
  showDataFolder(): void
  /** Open the folder that files from phones are saved in, or show one file in it. */
  showReceived(path?: string): void
  refreshNdiSources(): void
  /** Microphone level (0-100) while listening for Bible references. Returns an unsubscribe function. */
  onListenLevel(cb: (level: number) => void): () => void
  /** Sound from the chosen listening input: 16 kHz, 16-bit, mono PCM. */
  sendListenAudio(pcm: ArrayBuffer): void
}

// ---------------------------------------------------------------- helpers

declare global {
  // Set by the LAN pages so media loads over HTTP instead of the app's media: protocol.
  var __MEDIA_BASE__: string | undefined
  /** App version from package.json, set at build time (renderer only). */
  const __APP_VERSION__: string
}

/** URL the renderers use to load a media file. */
export const mediaUrl = (id: string): string => `${globalThis.__MEDIA_BASE__ ?? 'media://file/'}${encodeURIComponent(id)}`

export const MEDIA_EXTENSIONS: Record<MediaKind, string[]> = {
  image: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp'],
  video: ['mp4', 'm4v', 'mov', 'webm']
}

/** Current video position in ms. */
export const playbackPosition = (p: Playback, now: number): number => (p.playing ? now - p.anchor : p.positionMs)
