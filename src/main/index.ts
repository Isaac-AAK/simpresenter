import { app, BrowserWindow, dialog, ipcMain, Menu, protocol, shell } from 'electron'
import { existsSync, mkdirSync, unlinkSync } from 'node:fs'
import { logError } from './log'
import { backupTo, closeDb, dbPath, stats as dbStats } from './db'
import { basename, join } from 'node:path'
import { MEDIA_EXTENSIONS, type Action, type MediaKind } from '../shared/types'
import { installBible, listTranslations, lookup, search } from './bible'
import { LanServer } from './lan'
import { serveFile } from './media'
import { NdiManager } from './ndi'
import { importPresentationFiles, importSlides, openService, openServiceFile, saveService } from './service'
import { addMedia } from './mediaLibrary'
import { receivedFolder } from './received'
import { SongLibrary } from './songLibrary'
import { SpeechListener } from './speech'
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

process.on('uncaughtException', (e) => logError('main', e))
process.on('unhandledRejection', (e) => logError('main-promise', e))

// Only one copy may run. A second copy must stop before touching any data
// (app.quit() alone would still let the startup code below run once).
const isFirstInstance = app.requestSingleInstanceLock()
if (!isFirstInstance) app.quit()

void app.whenReady().then(() => {
  if (!isFirstInstance) return
  // Installed app: no menu, so Ctrl+R (reload), Ctrl+Shift+I (developer tools) etc. can't disturb a service.
  if (app.isPackaged) Menu.setApplicationMenu(null)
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

  // A .stageservice file double-clicked in Explorer arrives on the command line: at startup, or (while the
  // app is already running) through the second copy that Windows starts and that quits straight away.
  const openFromCommandLine = async (argv: string[]): Promise<void> => {
    const file = argv.slice(1).find((a) => /\.stageservice$/i.test(a) && existsSync(a))
    if (!file) return
    const current = store.get()
    if (current.items.length > 0 && current.serviceFile !== file) {
      if (control.isMinimized()) control.restore()
      control.show()
      const answer = await dialog.showMessageBox(control, {
        type: 'question',
        buttons: ['Open', 'Cancel'],
        // Cancel is the default: a stray Enter mid-service must never replace the running service.
        defaultId: 1,
        cancelId: 1,
        noLink: true,
        message: `Open “${basename(file)}”?`,
        detail: 'It replaces the service that is open now. Save the current one first (Ctrl+S) if you want to keep it.'
      })
      if (answer.response !== 0) return
    }
    const error = openServiceFile(store, file)
    if (error) void dialog.showMessageBox(control, { type: 'warning', message: error })
  }
  control.webContents.once('did-finish-load', () => void openFromCommandLine(process.argv))
  app.on('second-instance', (_e, argv) => {
    if (control.isDestroyed()) return
    if (control.isMinimized()) control.restore()
    control.show()
    control.focus()
    void openFromCommandLine(argv)
  })

  const outputs = new OutputManager(store)
  const lan = new LanServer(store)
  const ndi = new NdiManager(store)
  const listener = new SpeechListener(store)

  store.subscribe((state) => {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) win.webContents.send('state:changed', state)
    }
    outputs.sync(state)
    lan.sync(state)
    ndi.sync(state)
    listener.sync(state)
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
    addMedia(store, result.filePaths, wanted)
  })
  // Files dropped from Explorer (any number, images and videos mixed).
  ipcMain.handle('media:add', (_e, paths: unknown) => {
    const files = (Array.isArray(paths) ? paths : []).filter((p): p is string => typeof p === 'string' && p !== '' && existsSync(p))
    const { skipped } = addMedia(store, files)
    if (skipped.length === 0) return ''
    const names = skipped.slice(0, 3).join(', ') + (skipped.length > 3 ? ` and ${skipped.length - 3} more` : '')
    return `Skipped ${names}: only images (${MEDIA_EXTENSIONS.image.join(', ')}) and videos (${MEDIA_EXTENSIONS.video.join(', ')}) can be added.`
  })

  ipcMain.handle('service:open', () => openService(store, control))
  ipcMain.handle('service:save', (_e, saveAs: boolean) => saveService(store, control, !!saveAs))
  ipcMain.handle('slides:import', async (_e, kind: 'images' | 'powerpoint') => {
    const error = await importSlides(store, control, kind === 'powerpoint' ? 'powerpoint' : 'images')
    if (error) logError('slides:import', error)
    return error
  })

  // Presentations dropped from Explorer onto the Presentations tab.
  ipcMain.handle('slides:importFiles', async (_e, paths: unknown) => {
    const files = (Array.isArray(paths) ? paths : []).filter((p): p is string => typeof p === 'string' && p !== '' && existsSync(p))
    const error = await importPresentationFiles(store, files)
    if (error) logError('slides:importFiles', error)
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
  ipcMain.handle('songs:save', (_e, song: { id?: string; title: string; text: string; footer?: string }) => {
    try {
      return songs.save({ id: song?.id ? String(song.id) : undefined, title: song?.title, text: song?.text, footer: song?.footer })
    } catch (e) {
      logError('songs:save', e)
      return { error: `Couldn't save the song: ${e instanceof Error ? e.message : String(e)}` }
    }
  })
  ipcMain.handle('songs:delete', (_e, id: string) => songs.delete(String(id)))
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
  // Files sent from phones: show one in Explorer, or open the folder.
  ipcMain.on('received:show', (_e, path: unknown) => {
    const known = typeof path === 'string' && store.get().received.some((r) => r.path === path)
    if (known && existsSync(path)) shell.showItemInFolder(path)
    else {
      mkdirSync(receivedFolder(), { recursive: true })
      void shell.openPath(receivedFolder())
    }
  })

  ipcMain.on('ndi:refresh', () => ndi.refreshSources())
  ipcMain.on('listen:audio', (_e, pcm: unknown) => listener.feed(pcm))

  // The control window is the app: closing it closes the outputs and quits.
  control.on('closed', () => {
    outputs.closeAll()
    ndi.stop()
    listener.stop()
    lan.stop()
    app.quit()
  })
  app.on('before-quit', () => {
    store.saveNow()
    closeDb() // fold the write-ahead log back into stage-app.db
  })
})

app.on('window-all-closed', () => app.quit())
