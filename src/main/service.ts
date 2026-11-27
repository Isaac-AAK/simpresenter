import { app, dialog, type BrowserWindow } from 'electron'
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, extname, join } from 'node:path'
import { MEDIA_EXTENSIONS, type Item, type MediaFile } from '../shared/types'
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

/** Export every slide of a PowerPoint file as PNG using the installed PowerPoint. */
function exportPowerPoint(file: string, outDir: string): Promise<void> {
  // Paths are passed through environment variables, never spliced into the script.
  const script = `
$ErrorActionPreference = 'Stop'
$ppt = New-Object -ComObject PowerPoint.Application
try {
  $pres = $ppt.Presentations.Open($env:SA_PPT_FILE, $true, $false, $false)
  $pres.Export($env:SA_PPT_OUT, 'PNG', 1920, 1080)
  $pres.Close()
} finally {
  if ($ppt.Presentations.Count -eq 0) { $ppt.Quit() }
}`
  return new Promise((resolve, reject) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
      { env: { ...process.env, SA_PPT_FILE: file, SA_PPT_OUT: outDir }, timeout: 180_000, windowsHide: true },
      (err, _out, stderr) => (err ? reject(new Error(stderr.trim() || err.message)) : resolve())
    )
  })
}

/** Add an "images" item made from picked pictures or a PowerPoint file. */
export async function importSlides(store: StateStore, win: BrowserWindow, kind: 'images' | 'powerpoint'): Promise<string | null> {
  const result = await dialog.showOpenDialog(win, {
    title: kind === 'powerpoint' ? 'Import PowerPoint' : 'Import pictures as slides',
    properties: kind === 'powerpoint' ? ['openFile'] : ['openFile', 'multiSelections'],
    filters:
      kind === 'powerpoint'
        ? [{ name: 'PowerPoint', extensions: ['pptx', 'ppt', 'pps', 'ppsx'] }]
        : [{ name: 'Images', extensions: MEDIA_EXTENSIONS.image }]
  })
  if (result.canceled || result.filePaths.length === 0) return null

  let files: string[]
  let title: string
  try {
    if (kind === 'powerpoint') {
      const src = result.filePaths[0]
      title = basename(src, extname(src))
      // PowerPoint can't always see the app's data folder (Office sandboxes AppData), so export
      // to a temp folder first and then copy the pictures into the app's folder.
      const tempDir = mkdtempSync(join(tmpdir(), 'simpresenter-ppt-'))
      const outDir = join(app.getPath('userData'), 'slides', randomUUID())
      try {
        await exportPowerPoint(src, tempDir)
        // PowerPoint names them Slide1.PNG, Slide2.PNG, … — sort by number, not text.
        const num = (f: string): number => Number(/(\d+)/.exec(f)?.[1] ?? 0)
        const pngs = readdirSync(tempDir)
          .filter((f) => /\.png$/i.test(f))
          .sort((a, b) => num(a) - num(b))
        if (pngs.length === 0) return 'PowerPoint exported no slides.'
        mkdirSync(outDir, { recursive: true })
        files = pngs.map((f) => {
          copyFileSync(join(tempDir, f), join(outDir, f))
          return join(outDir, f)
        })
      } finally {
        rmSync(tempDir, { recursive: true, force: true })
      }
    } else {
      files = result.filePaths
      title = files.length === 1 ? basename(files[0], extname(files[0])) : 'Pictures'
    }
  } catch (e) {
    return `PowerPoint import failed (is Microsoft PowerPoint installed?): ${errorText(e)}`
  }

  const state = store.get()
  const media: MediaFile[] = files.map((path) => ({ id: randomUUID(), name: basename(path), path, kind: 'image', hidden: true }))
  const item: Item = { id: randomUUID(), title, text: '', kind: 'images', images: media.map((m) => m.id) }
  store.patch({ media: [...state.media, ...media], items: [...state.items, item] })
  return null
}
