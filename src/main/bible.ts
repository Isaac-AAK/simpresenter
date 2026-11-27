import { app } from 'electron'
import { existsSync, readdirSync, readFileSync, renameSync } from 'node:fs'
import { basename, extname, join } from 'node:path'
import { getDb, transaction } from './db'
import { BOOK_NAMES, formatReference, parseReference } from '../shared/bibleRef'
import type { BibleTranslation, PassageResult, SearchResult, Verse } from '../shared/types'

/** Compact on-disk format: books[book-1][chapter-1][verse-1] = text. */
export interface BibleFile {
  id: string
  name: string
  books: string[][][]
  /** Book names in the translation's own language (e.g. Twi "Nnwom" for Psalms); English is used if missing. */
  bookNames?: string[]
}

/** The reference as shown on screen, using the translation's own book names when it has them. */
function label(bible: BibleFile, book: number, chapter: number, verseStart?: number, verseEnd?: number, chapterEnd?: number): string {
  const english = formatReference(book, chapter, verseStart, verseEnd, chapterEnd)
  const own = bible.bookNames?.[book - 1]
  return own ? english.replace(BOOK_NAMES[book - 1], own) : english
}

/**
 * Store a translation in the database (replacing any earlier copy with the same id),
 * e.g. the Twi Bible from an EasyWorship import or a file the user imported.
 */
export function saveBible(bible: BibleFile, source = 'import'): void {
  const d = getDb()
  transaction(() => {
    d.prepare('DELETE FROM translations WHERE id = ?').run(bible.id) // verses go with it (ON DELETE CASCADE)
    d.prepare('INSERT INTO translations (id, name, book_names, source) VALUES (?, ?, ?, ?)').run(
      bible.id,
      bible.name,
      bible.bookNames?.some(Boolean) ? JSON.stringify(bible.bookNames) : null,
      source
    )
    const insert = d.prepare('INSERT INTO verses (translation, book, chapter, verse, text) VALUES (?, ?, ?, ?, ?)')
    bible.books.forEach((chapters, b) =>
      chapters?.forEach((verses, c) =>
        verses?.forEach((text, v) => {
          if (text) insert.run(bible.id, b + 1, c + 1, v + 1, text)
        })
      )
    )
  })
  cache.delete(bible.id)
}

const bundledDir = (): string => (app.isPackaged ? join(process.resourcesPath, 'bibles') : join(app.getAppPath(), 'resources', 'bibles'))
const legacyUserDir = (): string => join(app.getPath('userData'), 'bibles')

const cache = new Map<string, BibleFile>()
let prepared = false

/**
 * First use: put the bundled translations (KJV, ASV) into the database, and move translations that
 * older versions kept as JSON files in the data folder (e.g. TWI) into it too.
 */
function prepare(): void {
  if (prepared) return
  prepared = true
  const d = getDb()
  const have = new Set((d.prepare('SELECT id FROM translations').all() as { id: string }[]).map((r) => r.id))
  const loadDir = (dir: string, source: string): boolean => {
    if (!existsSync(dir)) return false
    for (const f of readdirSync(dir).filter((f) => f.endsWith('.json'))) {
      try {
        const bible = JSON.parse(readFileSync(join(dir, f), 'utf8')) as BibleFile
        if (bible.id && !have.has(bible.id)) {
          saveBible(bible, source)
          have.add(bible.id)
        }
      } catch {
        // skip unreadable files
      }
    }
    return true
  }
  loadDir(bundledDir(), 'bundled')
  if (loadDir(legacyUserDir(), 'import')) {
    try {
      renameSync(legacyUserDir(), legacyUserDir() + '.migrated')
    } catch {
      // folder in use: it'll just be skipped next time (already in the database)
    }
  }
}

/** Read a translation from the database into memory (31,000 verses load in a few milliseconds). */
function load(id: string): BibleFile | null {
  const hit = cache.get(id)
  if (hit) return hit
  prepare()
  const d = getDb()
  const t = d.prepare('SELECT id, name, book_names FROM translations WHERE id = ?').get(id) as
    | { id: string; name: string; book_names: string | null }
    | undefined
  if (!t) return null
  const books: string[][][] = Array.from({ length: 66 }, () => [])
  for (const v of d.prepare('SELECT book, chapter, verse, text FROM verses WHERE translation = ? ORDER BY book, chapter, verse').iterate(id) as Iterable<{
    book: number
    chapter: number
    verse: number
    text: string
  }>) {
    const chapters = books[v.book - 1]
    if (!chapters) continue
    ;(chapters[v.chapter - 1] ??= [])[v.verse - 1] = v.text
  }
  // Fill gaps so chapter and verse arrays are dense.
  const dense = books.map((chs) => Array.from(chs, (vs) => Array.from(vs ?? [], (x) => x ?? '')))
  const bible: BibleFile = { id: t.id, name: t.name, books: dense, bookNames: t.book_names ? (JSON.parse(t.book_names) as string[]) : undefined }
  cache.set(id, bible)
  return bible
}

export function listTranslations(): BibleTranslation[] {
  prepare()
  return getDb().prepare('SELECT id, name FROM translations ORDER BY id').all() as unknown as BibleTranslation[]
}

export function lookup(reference: string, translation: string): PassageResult | string {
  const bible = load(translation)
  if (!bible) return `Translation "${translation}" isn't installed.`
  const ref = parseReference(reference)
  if (!ref) return `Couldn't read "${reference}" as a reference. Try e.g. John 3:16, ps 23, 1 cor 13:4-7.`
  const book = bible.books[ref.book - 1]
  if (!book) return 'That book is missing from this translation.'

  // Single-chapter books: "Jude 3" means verse 3.
  if (book.length === 1 && ref.verseStart === undefined && ref.chapter > 1) {
    ref.verseStart = ref.verseEnd = ref.chapter
    ref.chapter = 1
  }
  const chapterEnd = ref.chapterEnd ?? ref.chapter
  if (!book[ref.chapter - 1]?.length) return `${formatReference(ref.book, ref.chapter)} isn't in this translation (it has ${book.filter((c) => c?.length).length} chapters of this book).`

  const verses: Verse[] = []
  for (let c = ref.chapter; c <= chapterEnd && c <= book.length; c++) {
    const chapter = book[c - 1]
    const from = c === ref.chapter ? (ref.verseStart ?? 1) : 1
    const to = c === chapterEnd ? (ref.verseEnd ?? chapter.length) : chapter.length
    for (let v = from; v <= Math.min(to, chapter.length); v++) {
      if (chapter[v - 1]) verses.push({ book: ref.book, chapter: c, verse: v, text: chapter[v - 1] })
    }
  }
  if (verses.length === 0) return `No verses found for ${reference}.`
  const last = verses[verses.length - 1]
  const shown =
    ref.verseStart === undefined
      ? label(bible, ref.book, ref.chapter)
      : label(bible, ref.book, ref.chapter, verses[0].verse, last.verse, last.chapter !== ref.chapter ? last.chapter : undefined)
  return { reference: shown, translation: bible.id, verses }
}

/** Verses containing every word of the query (case-insensitive). */
export function search(query: string, translation: string, limit = 200): SearchResult[] {
  const bible = load(translation)
  const words = query.toLowerCase().split(/\s+/).filter((w) => w.length > 0)
  if (!bible || words.length === 0) return []
  const results: SearchResult[] = []
  bible.books.forEach((chapters, b) =>
    chapters.forEach((verses, c) =>
      verses.forEach((text, v) => {
        if (results.length >= limit) return
        const lower = text.toLowerCase()
        if (words.every((w) => lower.includes(w))) {
          results.push({ reference: label(bible, b + 1, c + 1, v + 1), verse: { book: b + 1, chapter: c + 1, verse: v + 1, text } })
        }
      })
    )
  )
  return results
}

const decodeXml = (s: string): string =>
  s
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim()

/** Read a translation file the user picked: our format, scrollmapper JSON, or Zefania XML. */
function parseBibleFile(path: string): BibleFile {
  const raw = readFileSync(path, 'utf8')
  const fallbackId = basename(path, extname(path)).toUpperCase().slice(0, 12)

  if (extname(path).toLowerCase() === '.xml') {
    const name = /biblename="([^"]*)"/i.exec(raw)?.[1] ?? fallbackId
    const books: string[][][] = []
    for (const bm of raw.matchAll(/<BIBLEBOOK\b[^>]*\bbnumber="(\d+)"[^>]*>([\s\S]*?)<\/BIBLEBOOK>/gi)) {
      const b = Number(bm[1])
      if (b < 1 || b > 66) continue
      const chapters: string[][] = []
      for (const cm of bm[2].matchAll(/<CHAPTER\b[^>]*\bcnumber="(\d+)"[^>]*>([\s\S]*?)<\/CHAPTER>/gi)) {
        const verses: string[] = []
        for (const vm of cm[2].matchAll(/<VERS\b[^>]*\bvnumber="(\d+)"[^>]*>([\s\S]*?)<\/VERS>/gi)) verses[Number(vm[1]) - 1] = decodeXml(vm[2])
        chapters[Number(cm[1]) - 1] = Array.from(verses, (v) => v ?? '')
      }
      books[b - 1] = Array.from(chapters, (c) => c ?? [])
    }
    if (books.filter(Boolean).length === 0) throw new Error('No books found. Is this a Zefania XML Bible?')
    return { id: fallbackId, name, books: Array.from({ length: 66 }, (_, i) => books[i] ?? []) }
  }

  const data = JSON.parse(raw) as Record<string, unknown>
  if (Array.isArray(data.books) && Array.isArray(data.books[0])) {
    const f = data as unknown as BibleFile
    return { id: f.id ?? fallbackId, name: f.name ?? fallbackId, books: f.books }
  }
  if (Array.isArray(data.books)) {
    // scrollmapper: { translation, books: [{ name, chapters: [{ chapter, verses: [{ verse, text }] }] }] }
    type SmBook = { chapters: { verses: { verse: number; text: string }[] }[] }
    const books = (data.books as SmBook[]).slice(0, 66).map((b) =>
      b.chapters.map((c) => {
        const verses: string[] = []
        for (const v of c.verses) verses[v.verse - 1] = v.text.replace(/\[([^\]]*)\]/g, '$1').trim()
        return Array.from(verses, (v) => v ?? '')
      })
    )
    const name = typeof data.translation === 'string' ? data.translation.split(':').pop()!.trim() : fallbackId
    return { id: fallbackId, name, books }
  }
  throw new Error('Unrecognised Bible file format.')
}

/** Install a user-supplied translation. Returns an error message or null. */
export function installBible(path: string): string | null {
  try {
    saveBible(parseBibleFile(path), 'import')
    return null
  } catch (e) {
    return e instanceof Error ? e.message : String(e)
  }
}
