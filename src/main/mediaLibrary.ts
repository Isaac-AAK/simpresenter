import { randomUUID } from 'node:crypto'
import { basename, extname } from 'node:path'
import { MEDIA_EXTENSIONS, type MediaFile, type MediaKind } from '../shared/types'
import type { StateStore } from './state'

/** The kind of media a file is, by its extension (or undefined for anything else). */
export function mediaKindOf(path: string, kinds: MediaKind[] = ['image', 'video']): MediaKind | undefined {
  const ext = extname(path).slice(1).toLowerCase()
  return kinds.find((k) => MEDIA_EXTENSIONS[k].includes(ext))
}

/**
 * Adds files to the media library, once each (a file already there is reused).
 * Returns the library entries for the files given, and the names of files that aren't a usable kind.
 */
export function addMedia(store: StateStore, paths: string[], kinds: MediaKind[] = ['image', 'video']): { files: MediaFile[]; skipped: string[] } {
  const state = store.get()
  const skipped: string[] = []
  const files: MediaFile[] = []
  const known = new Map(state.media.filter((m) => !m.hidden).map((m) => [m.path.toLowerCase(), m]))
  const added: MediaFile[] = []
  for (const p of paths) {
    const kind = mediaKindOf(p, kinds)
    if (!kind) {
      skipped.push(basename(p))
      continue
    }
    let file = known.get(p.toLowerCase())
    if (!file) {
      file = { id: randomUUID(), name: basename(p), path: p, kind }
      known.set(p.toLowerCase(), file)
      added.push(file)
    }
    files.push(file)
  }
  if (added.length) store.patch({ media: [...state.media, ...added] })
  return { files, skipped }
}
