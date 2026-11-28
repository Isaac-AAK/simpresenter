import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron'
import type { Action, ShowState, StageApi } from '../shared/types'

const api: StageApi = {
  getState: () => ipcRenderer.invoke('state:get'),
  onState: (cb) => {
    const listener = (_e: IpcRendererEvent, state: ShowState): void => cb(state)
    ipcRenderer.on('state:changed', listener)
    return () => ipcRenderer.removeListener('state:changed', listener)
  },
  dispatch: (action: Action) => ipcRenderer.send('action', action),
  importMedia: (kinds) => ipcRenderer.invoke('media:import', kinds),
  // A dropped file's path is only known here, in the preload (pages can't see paths).
  addMediaFiles: (files) => ipcRenderer.invoke('media:add', Array.from(files, (f) => webUtils.getPathForFile(f)).filter(Boolean)),
  identifyDisplays: () => ipcRenderer.send('displays:identify'),
  openService: () => ipcRenderer.invoke('service:open'),
  saveService: (saveAs) => ipcRenderer.invoke('service:save', saveAs),
  importSlides: (kind) => ipcRenderer.invoke('slides:import', kind),
  importPresentationFiles: (files) => ipcRenderer.invoke('slides:importFiles', Array.from(files, (f) => webUtils.getPathForFile(f)).filter(Boolean)),
  bibleTranslations: () => ipcRenderer.invoke('bible:list'),
  bibleLookup: (ref, tr) => ipcRenderer.invoke('bible:lookup', ref, tr),
  bibleSearch: (q, tr) => ipcRenderer.invoke('bible:search', q, tr),
  importBible: () => ipcRenderer.invoke('bible:import'),
  songSearch: (q) => ipcRenderer.invoke('songs:search', q),
  songGet: (id) => ipcRenderer.invoke('songs:get', id),
  songCount: () => ipcRenderer.invoke('songs:count'),
  songSave: (song) => ipcRenderer.invoke('songs:save', song),
  songDelete: (id) => ipcRenderer.invoke('songs:delete', id),
  importEasyWorship: () => ipcRenderer.invoke('songs:importEasyWorship'),
  dataStats: () => ipcRenderer.invoke('data:stats'),
  backupData: () => ipcRenderer.invoke('data:backup'),
  showDataFolder: () => ipcRenderer.send('data:showFolder'),
  showReceived: (path) => ipcRenderer.send('received:show', path),
  refreshNdiSources: () => ipcRenderer.send('ndi:refresh'),
  sendListenAudio: (pcm) => ipcRenderer.send('listen:audio', pcm),
  onListenLevel: (cb) => {
    const listener = (_e: IpcRendererEvent, level: number): void => cb(level)
    ipcRenderer.on('listen:level', listener)
    return () => ipcRenderer.removeListener('listen:level', listener)
  }
}

contextBridge.exposeInMainWorld('stage', api)

// Errors in any window are logged by the main process.
window.addEventListener('error', (e) => ipcRenderer.send('renderer:error', String(e.error?.stack ?? e.message)))
window.addEventListener('unhandledrejection', (e) => ipcRenderer.send('renderer:error', String(e.reason?.stack ?? e.reason)))

// NDI video frames arrive on a MessagePort handed over by the main process.
// Pass it into the page so frames don't get copied again across the isolation boundary.
ipcRenderer.on('ndi:port', (e) => {
  window.postMessage({ type: 'stage-ndi-port' }, '*', e.ports)
})
