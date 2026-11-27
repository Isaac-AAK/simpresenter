import { app, BrowserWindow, dialog, ipcMain, protocol, shell } from 'electron'
import { randomUUID } from 'node:crypto'
import { appendFileSync, existsSync, unlinkSync } from 'node:fs'
import { backupTo, closeDb, dbPath, stats as dbStats } from './db'
import { basename, extname, join } from 'node:path'
import { MEDIA_EXTENSIONS, type Action, type MediaKind } from '../shared/types'
import { installBible, listTranslations, lookup, search } from './bible'
import { LanServer } from './lan'
import { serveFile } from './media'
import { NdiManager } from './ndi'
import { importSlides, openService, saveService } from './service'
import { SongLibrary } from './songLibrary'
import { StateStore } from './state'
import { OutputManager, createWindow, identifyDisplays } from './windows'

// The app used to be called "Stage App". Its data folder (%APPDATA%\Stage App) holds the database and
// imported slide pictures, which the show refers to by full path, so keep using it rather than moving it.
// Must run before anything reads the data folder (including the single-instance lock below).
// SIMPRESENTER_DATA=<folder> runs on another data folder instead (for testing without touching the real show).
const oldDataFolder = join(app.getPath('appData'), 'Stage App')
if (process.env['SIMPRESENTER_DATA']) app.setPath('userData', process.env['SIMPRESENTER_DATA'])
else if (existsSync(join(oldDataFolder, 'stage-app.db'))) app.setPath('userData', oldDataFolder)

// `media://file/<id>` serves imported media files to the renderers (they can't read file:// directly).
protocol.registerSchemesAsPrivileged([
  { scheme: 'media', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }
])

// Keep a log of unexpected errors instead of crashing in the middle of a service.
const logError = (where: string, e: unknown): void => {
  const line = `${new Date().toISOString()} [${where}] ${e instanceof Error ? (e.stack ?? e.message) : String(e)}\n`
  console.error(line)
  try {
    appendFileSync(join(app.getPath('userData'), 'errors.log'), line)
  } catch {
    // nowhere left to report it
  }
}
process.on('uncaughtException', (e) => logError('main', e))
process.on('unhandledRejection', (e) => logError('main-promise', e))

// Only one copy may run. A second copy must stop before touching any data
// (app.quit() alone would still let the startup code below run once).
const isFirstInstance = app.requestSingleInstanceLock()
if (!isFirstInstance) app.quit()

void app.whenReady().then(() => {
  if (!isFirstInstance) return
  const store = new StateStore()
  // Registered before any window opens, so a fast-loading window never asks too early.
  ipcMain.handle('state:get', () => store.get())

  protocol.handle('media', (req) => {
    const id = decodeURIComponent(new URL(req.url).pathname.slice(1))
    const file = store.get().media.find((m) => m.id === id) // only files the operator imported
    if (!file) return new Response('Not found', { status: 404 })
    return serveFile(file.path, req)
  })

  const control = createWindow('control', { width: 1440, height: 900, minWidth: 1100, minHeight: 680 })
  control.once('ready-to-show', () => control.maximize())
  const outputs = new OutputManager(store)
  const lan = new LanServer(store)
  const ndi = new NdiManager(store)

  store.subscribe((state) => {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) win.webContents.send('state:changed', state)
    }
    outputs.sync(state)
    lan.sync(state)
    ndi.sync(state)
  })
  lan.sync(store.get())
  ndi.sync(store.get())

  ipcMain.on('action', (_e, action: Action) => {
    if (action && typeof action === 'object' && typeof action.type === 'string') store.dispatch(action)
  })
  ipcMain.on('displays:identify', () => identifyDisplays())
  ipcMain.on('renderer:error', (e, message: string) => logError(`renderer ${e.sender.getTitle()}`, message))

  ipcMain.handle('media:import', async (_e, kinds: MediaKind[]) => {
    const wanted = (Array.isArray(kinds) ? kinds : []).filter((k) => k in MEDIA_EXTENSIONS)
    if (wanted.length === 0) return
    const extensions = wanted.flatMap((k) => MEDIA_EXTENSIONS[k])
    const label = wanted.length === 2 ? 'Images and videos' : wanted[0] === 'video' ? 'Videos' : 'Images'
    const result = await dialog.showOpenDialog(control, {
      title: `Add ${label.toLowerCase()}`,
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: label, extensions }]
    })
    if (result.canceled) return
    const kindOf = (p: string): MediaKind | undefined => {
      const ext = extname(p).slice(1).toLowerCase()
      return wanted.find((k) => MEDIA_EXTENSIONS[k].includes(ext))
    }
    const state = store.get()
    const added = result.filePaths
      .filter((p) => !state.media.some((m) => m.path === p && !m.hidden))
      .flatMap((p) => {
        const kind = kindOf(p)
        return kind ? [{ id: randomUUID(), name: basename(p), path: p, kind }] : []
      })
    store.patch({ media: [...state.media, ...added] })
  })

  ipcMain.handle('service:open', () => openService(store, control))
  ipcMain.handle('service:save', (_e, saveAs: boolean) => saveService(store, control, !!saveAs))
  ipcMain.handle('slides:import', async (_e, kind: 'images' | 'powerpoint') => {
    const error = await importSlides(store, control, kind === 'powerpoint' ? 'powerpoint' : 'images')
    if (error) logError('slides:import', error)
    return error
  })

  ipcMain.handle('bible:list', () => listTranslations())
  ipcMain.handle('bible:lookup', (_e, ref: string, tr: string) => lookup(String(ref), String(tr)))
  ipcMain.handle('bible:search', (_e, q: string, tr: string) => search(String(q), String(tr)))
  ipcMain.handle('bible:import', async () => {
    const result = await dialog.showOpenDialog(control, {
      title: 'Import a Bible translation',
      properties: ['openFile'],
      filters: [{ name: 'Bible (Zefania XML or JSON)', extensions: ['xml', 'json'] }]
    })
    if (result.canceled || result.filePaths.length === 0) return null
    return installBible(result.filePaths[0])
  })

  const songs = new SongLibrary()
  ipcMain.handle('songs:search', (_e, q: string) => songs.search(String(q)))
  ipcMain.handle('songs:get', (_e, id: string) => songs.get(String(id)))
  ipcMain.handle('songs:count', () => songs.count)
  ipcMain.handle('songs:importEasyWorship', async () => {
    const result = await dialog.showOpenDialog(control, {
      title: 'Choose your EasyWorship profile folder (e.g. “calvary media”)',
      properties: ['openDirectory']
    })
    if (result.canceled || result.filePaths.length === 0) return null
    try {
      return songs.importEasyWorship(result.filePaths[0])
    } catch (e) {
      logError('songs:importEasyWorship', e)
      return `Import failed: ${e instanceof Error ? e.message : String(e)}`
    }
  })

  ipcMain.handle('data:stats', () => {
    store.saveNow()
    return dbStats()
  })
  ipcMain.handle('data:backup', async () => {
    const result = await dialog.showSaveDialog(control, {
      title: 'Back up SimPresenter data',
      defaultPath: join(app.getPath('documents'), `SimPresenter backup ${new Date().toISOString().slice(0, 10)}.db`),
      filters: [{ name: 'SQLite database', extensions: ['db'] }]
    })
    if (result.canceled || !result.filePath) return null
    try {
      store.saveNow()
      if (existsSync(result.filePath)) unlinkSync(result.filePath) // SQLite won't write over an existing file
      backupTo(result.filePath)
      return `Backed up to ${result.filePath}`
    } catch (e) {
      logError('data:backup', e)
      return `Backup failed: ${e instanceof Error ? e.message : String(e)}`
    }
  })
  ipcMain.on('data:showFolder', () => shell.showItemInFolder(dbPath()))

  ipcMain.on('ndi:refresh', () => ndi.refreshSources())

  // The control window is the app: closing it closes the outputs and quits.
  control.on('closed', () => {
    outputs.closeAll()
    ndi.stop()
    lan.stop()
    app.quit()
  })
  app.on('before-quit', () => {
    store.saveNow()
    closeDb() // fold the write-ahead log back into stage-app.db
  })
})

app.on('window-all-closed', () => app.quit())
