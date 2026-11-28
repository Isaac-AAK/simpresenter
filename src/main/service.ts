import { app, dialog, type BrowserWindow } from 'electron'
import { randomUUID } from 'node:crypto'
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, extname, join } from 'node:path'
import { MEDIA_EXTENSIONS, type Item, type MediaFile } from '../shared/types'
import { exportPresentation, PRESENTATION_EXTENSIONS } from './presentation'
import type { StateStore } from './state'

const FORMAT = 'stage-app-service'

interface ServiceFile {
  format: typeof FORMAT
  version: 1
  items: Item[]
  /** Media files the items use (image slides). */
  media: MediaFile[]
}

const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e))

function write(store: StateStore, path: string): void {
  const state = store.get()
  const used = new Set(state.items.flatMap((i) => i.images ?? []))
  // The Bible/Songs tabs' reusable live items are saved as ordinary items.
  const items = state.items.map(({ bibleLive: _b, songLive: _s, ...i }) => i)
  const file: ServiceFile = { format: FORMAT, version: 1, items, media: state.media.filter((m) => used.has(m.id)) }
  const tmp = path + '.tmp'
  writeFileSync(tmp, JSON.stringify(file, null, 2))
  renameSync(tmp, path)
  store.patch({ serviceFile: path })
}

export async function saveService(store: StateStore, win: BrowserWindow, saveAs: boolean): Promise<string | null> {
  let path = store.get().serviceFile
  if (saveAs || !path) {
    const result = await dialog.showSaveDialog(win, {
      title: 'Save service',
      defaultPath: path ?? join(app.getPath('documents'), `Service ${new Date().toISOString().slice(0, 10)}.stageservice`),
      filters: [{ name: 'SimPresenter service', extensions: ['stageservice'] }]
    })
    if (result.canceled || !result.filePath) return null
    path = result.filePath
  }
  try {
    write(store, path)
    return null
  } catch (e) {
    return `Couldn't save: ${errorText(e)}`
  }
}

export async function openService(store: StateStore, win: BrowserWindow): Promise<string | null> {
  const result = await dialog.showOpenDialog(win, {
    title: 'Open service',
    properties: ['openFile'],
    filters: [{ name: 'SimPresenter service', extensions: ['stageservice'] }]
  })
  if (result.canceled || result.filePaths.length === 0) return null
  return openServiceFile(store, result.filePaths[0])
}

/** Load a service file (from the Open dialog, or a .stageservice file double-clicked in Explorer). */
export function openServiceFile(store: StateStore, path: string): string | null {
  try {
    const file = JSON.parse(readFileSync(path, 'utf8')) as ServiceFile
    if (file.format !== FORMAT || !Array.isArray(file.items)) return "That isn't a SimPresenter service file."
    const state = store.get()
    // Reuse media already in the library (same file on disk); add the rest.
    const idMap = new Map<string, string>()
    const media = [...state.media]
    for (const m of file.media ?? []) {
      const existing = media.find((x) => x.path === m.path)
      if (existing) idMap.set(m.id, existing.id)
      else {
        media.push(m)
        idMap.set(m.id, m.id)
      }
    }
    const items = file.items.map((i) => ({
      ...i,
      kind: i.kind ?? 'text',
      images: i.images?.map((id) => idMap.get(id) ?? id)
    }))
    store.patch({ items, media, serviceFile: path, live: { itemId: null, slideIndex: 0 }, textCleared: false })
    return null
  } catch (e) {
    return `Couldn't open: ${errorText(e)}`
  }
}

/** Turn a presentation file into picture slides (copied into the app's folder) plus its speaker notes. */
async function slidesFromPresentation(src: string): Promise<{ files: string[]; notes: string[] }> {
  // PowerPoint can't always see the app's data folder (Office sandboxes AppData), so export
  // to a temp folder first and then copy the pictures into the app's folder.
  const tempDir = mkdtempSync(join(tmpdir(), 'simpresenter-ppt-'))
  const outDir = join(app.getPath('userData'), 'slides', randomUUID())
  try {
    const { notes } = await exportPresentation(src, tempDir)
    // Named Slide1.PNG, Slide2.PNG, … — sort by number, not text.
    const num = (f: string): number => Number(/(\d+)/.exec(f)?.[1] ?? 0)
    const pngs = readdirSync(tempDir)
      .filter((f) => /\.png$/i.test(f))
      .sort((a, b) => num(a) - num(b))
    if (pngs.length === 0) throw new Error('The presentation has no slides to import.')
    mkdirSync(outDir, { recursive: true })
    const files = pngs.map((f) => {
      copyFileSync(join(tempDir, f), join(outDir, f))
      return join(outDir, f)
    })
    return { files, notes }
  } finally {
    rmSync(tempDir, { recursive: true, force: true })
  }
}

/**
 * Add an "images" item made from pictures (to the service), or from a presentation with its speaker notes
 * (to the Library only: it shows in the Presentations tab and joins the service when a slide is put on screen).
 */
function addSlidesItem(store: StateStore, title: string, files: string[], notes: string[], where: 'service' | 'library'): void {
  const state = store.get()
  const media: MediaFile[] = files.map((path) => ({ id: randomUUID(), name: basename(path), path, kind: 'image', hidden: true }))
  const item: Item = { id: randomUUID(), title, text: '', kind: 'images', images: media.map((m) => m.id) }
  // Speaker notes, for the presenter view and the stage display (only kept when there are some).
  if (notes.some((n) => n !== '')) item.notes = notes.slice(0, media.length)
  if (where === 'service') {
    store.patch({ media: [...state.media, ...media], items: [...state.items, item] })
    return
  }
  // Importing the same file again replaces the older copy in the Library.
  const library = [...state.library.filter((l) => !(l.kind === 'images' && l.title === title)), item].sort((a, b) => a.title.localeCompare(b.title))
  store.patch({ media: [...state.media, ...media], library })
}

/** Import presentation files (PowerPoint, OpenDocument, PDF) by path, e.g. dropped from Explorer. Returns problems, or null. */
export async function importPresentationFiles(store: StateStore, paths: string[]): Promise<string | null> {
  const problems: string[] = []
  for (const src of paths) {
    const ext = extname(src).slice(1).toLowerCase()
    if (!PRESENTATION_EXTENSIONS.includes(ext)) {
      problems.push(`${basename(src)}: not a presentation (PowerPoint, OpenDocument or PDF)`)
      continue
    }
    try {
      const { files, notes } = await slidesFromPresentation(src)
      addSlidesItem(store, basename(src, extname(src)), files, notes, 'library')
    } catch (e) {
      problems.push(`${basename(src)}: ${errorText(e)}`)
    }
  }
  return problems.length ? `Import failed – ${problems.join(' · ')}` : null
}

/** Add an "images" item made from picked pictures or presentations (PowerPoint, OpenDocument, PDF). */
export async function importSlides(store: StateStore, win: BrowserWindow, kind: 'images' | 'powerpoint'): Promise<string | null> {
  const result = await dialog.showOpenDialog(win, {
    title: kind === 'powerpoint' ? 'Import presentations' : 'Import pictures as slides',
    properties: ['openFile', 'multiSelections'],
    filters:
      kind === 'powerpoint'
        ? [
            { name: 'Presentations (PowerPoint, OpenDocument, PDF)', extensions: PRESENTATION_EXTENSIONS },
            { name: 'PowerPoint', extensions: PRESENTATION_EXTENSIONS.filter((e) => e !== 'pdf' && e !== 'odp') },
            { name: 'PDF', extensions: ['pdf'] }
          ]
        : [{ name: 'Images', extensions: MEDIA_EXTENSIONS.image }]
  })
  if (result.canceled || result.filePaths.length === 0) return null
  if (kind === 'powerpoint') return importPresentationFiles(store, result.filePaths)
  const files = result.filePaths
  addSlidesItem(store, files.length === 1 ? basename(files[0], extname(files[0])) : 'Pictures', files, [], 'service')
  return null
}
