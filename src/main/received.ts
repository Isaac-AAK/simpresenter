import { app } from 'electron'
import { randomUUID } from 'node:crypto'
import { createWriteStream, existsSync, mkdirSync, renameSync, rmSync } from 'node:fs'
import type { IncomingMessage } from 'node:http'
import { basename, extname, join } from 'node:path'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { ReceivedFile } from '../shared/types'
import { logError } from './log'
import { addMedia, mediaKindOf } from './mediaLibrary'
import { PRESENTATION_EXTENSIONS } from './presentation'
import { importPresentationFiles } from './service'
import type { StateStore } from './state'

/*
 * Files sent from phones (the /upload page on the network). Each is saved in Documents\SimPresenter\From phones
 * (so it's easy to find and survives the app), then:
 *  - pictures and videos are added to the media library,
 *  - PowerPoint / PDF files are imported into the Presentations tab,
 *  - anything else is just kept in the folder.
 */

/** Biggest file accepted: long service videos from phones can be several GB. */
export const MAX_UPLOAD_BYTES = 8 * 1024 ** 3

export function receivedFolder(): string {
  return join(app.getPath('documents'), 'SimPresenter', 'From phones')
}

/** A file name that's safe on Windows: no folders, no forbidden characters or reserved names. */
export function safeFileName(raw: string): string {
  let name = raw
    .split(/[\\/]/)
    .pop()!
    .replace(/[\u0000-\u001f<>:"|?*]/g, '_')
    .replace(/^[\s.]+|[\s.]+$/g, '')
  if (!name) name = 'file'
  if (/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name)) name = `_${name}`
  if (name.length > 120) {
    const ext = extname(name).slice(0, 12)
    name = name.slice(0, 120 - ext.length) + ext
  }
  return name
}

/** "photo.jpg", or "photo (2).jpg" when that's taken. */
function freePath(dir: string, name: string): string {
  const ext = extname(name)
  const stem = name.slice(0, name.length - ext.length)
  let path = join(dir, name)
  for (let n = 2; existsSync(path) || existsSync(`${path}.part`); n++) path = join(dir, `${stem} (${n})${ext}`)
  return path
}

const KEEP = 30 // received files listed in the app

/** Adds a newly received file to the top of the list, or updates one already listed where it is. */
function remember(store: StateStore, file: ReceivedFile): void {
  const list = store.get().received
  const received = list.some((r) => r.id === file.id) ? list.map((r) => (r.id === file.id ? file : r)) : [file, ...list].slice(0, KEEP)
  store.patch({ received })
}

/**
 * Saves an upload's body to the folder and hands it to the app. Resolves once the file is saved (a presentation
 * then carries on importing in the background); rejects if the upload breaks off or is too big.
 */
export async function receiveUpload(store: StateStore, req: IncomingMessage, rawName: string): Promise<ReceivedFile> {
  const dir = receivedFolder()
  mkdirSync(dir, { recursive: true })
  const name = safeFileName(rawName)
  const path = freePath(dir, name)
  const part = `${path}.part`

  let size = 0
  const counter = new Transform({
    transform(chunk: Buffer, _enc, done) {
      size += chunk.length
      if (size > MAX_UPLOAD_BYTES) done(new Error('File is too big (8 GB at most).'))
      else done(null, chunk)
    }
  })
  try {
    await pipeline(req, counter, createWriteStream(part))
    renameSync(part, path)
  } catch (e) {
    rmSync(part, { force: true })
    throw e
  }

  const ext = extname(path).slice(1).toLowerCase()
  const media = mediaKindOf(path)
  const file: ReceivedFile = {
    id: randomUUID(),
    name: basename(path),
    kind: media ?? (PRESENTATION_EXTENSIONS.includes(ext) ? 'presentation' : 'other'),
    size,
    at: Date.now(),
    status: 'saved',
    path
  }

  if (media) {
    file.mediaId = addMedia(store, [path]).files[0]?.id
    file.status = 'imported'
    remember(store, file)
  } else if (file.kind === 'presentation') {
    file.status = 'importing'
    remember(store, file)
    void importPresentationFiles(store, [path]).then((error) => {
      if (error) logError('received', error)
      remember(store, { ...file, status: error ? 'failed' : 'imported', note: error ?? undefined })
    })
  } else {
    remember(store, file)
  }
  return file
}
