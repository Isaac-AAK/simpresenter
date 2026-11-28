import { app } from 'electron'
import { randomUUID } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, renameSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { findBook } from '../shared/bibleRef'
import { ewSlides, slidesToSongText } from '../shared/ewRtf'
import type { Item, SongHit } from '../shared/types'
import { saveBible } from './bible'
import { getDb, transaction } from './db'

/** A song in the song database (kept out of the live show state: there can be thousands). */
interface StoredSong {
  id: string
  title: string
  text: string
  footer?: string
  /** EasyWorship-style search key from the start of the title, e.g. "PTH12", "PEH1". */
  code?: string
  source: string
}

/** For searching: lower-case, accents removed, and Twi letters typed as plain e/o. */
const fold = (s: string): string =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ɛ/g, 'e')
    .replace(/ɔ/g, 'o')

/** "PTH12 Monkamfo…" → "PTH12"; "PEH 1 Now thank…" → "PEH1". */
const codeOf = (title: string): string | undefined => {
  const m = /^([A-Za-z]{1,5})\s?(\d{1,4})(?![\d:])/.exec(title.trim())
  return m ? `${m[1].toUpperCase()}${Number(m[2])}` : undefined
}

export class SongLibrary {
  private songs: StoredSong[] = []
  private index: { title: string; text: string; code?: string; letters?: string; num?: number }[] = []
  private readonly legacyFile = join(app.getPath('userData'), 'songs.json')

  constructor() {
    this.migrateLegacyFile()
    this.songs = getDb().prepare('SELECT id, title, text, footer, code, source FROM songs ORDER BY title').all() as unknown as StoredSong[]
    for (const s of this.songs) {
      if (s.footer === null) delete s.footer
      if (s.code === null) delete s.code
    }
    this.reindex()
  }

  /** Songs used to be kept in songs.json; move them into the database once (only into an empty song table). */
  private migrateLegacyFile(): void {
    if (!existsSync(this.legacyFile)) return
    try {
      const empty = (getDb().prepare('SELECT COUNT(*) AS n FROM songs').get() as { n: number }).n === 0
      if (empty) {
        const old = (JSON.parse(readFileSync(this.legacyFile, 'utf8')) as { songs: StoredSong[] }).songs
        this.write(old, null)
      }
      renameSync(this.legacyFile, this.legacyFile + '.migrated')
    } catch {
      // leave the old file alone if it can't be read
    }
  }

  /** Save songs to the database, replacing earlier songs from `replaceSource` (all in one transaction). */
  private write(songs: StoredSong[], replaceSource: string | null): void {
    const d = getDb()
    const now = Date.now()
    transaction(() => {
      if (replaceSource) d.prepare('DELETE FROM songs WHERE source = ?').run(replaceSource)
      const insert = d.prepare(
        'INSERT OR REPLACE INTO songs (id, title, text, footer, code, source, created, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
      )
      for (const s of songs) insert.run(s.id, s.title, s.text, s.footer ?? null, s.code ?? null, s.source, now, now)
    })
  }

  get count(): number {
    return this.songs.length
  }

  private reindex(): void {
    this.index = this.songs.map((s) => {
      const m = s.code ? /^([A-Z]+)(\d+)$/.exec(s.code) : null
      return { title: fold(s.title), text: fold(s.text), code: s.code, letters: m?.[1], num: m ? Number(m[2]) : undefined }
    })
  }

  /**
   * Search like EasyWorship: a key such as "PTH12" (or "pth 12") finds that hymn first, then others
   * starting with it (PTH120…); letters alone ("PEH") list that hymnal in number order; anything else
   * matches titles first, then lyrics.
   */
  search(query: string, limit = 100): SongHit[] {
    const q = fold(query.trim())
    if (!q) return []
    const hit = (i: number): SongHit => {
      const s = this.songs[i]
      return { id: s.id, title: s.title, code: s.code, preview: s.text.replace(/\[[^\]]*\]/g, '').trim().split('\n')[0]?.slice(0, 90) ?? '' }
    }

    const key = /^([a-z]{1,5})\s*(\d{1,4})$/.exec(q)
    if (key) {
      const letters = key[1].toUpperCase()
      const digits = key[2]
      const exact: number[] = []
      const prefix: number[] = []
      this.index.forEach((x, i) => {
        if (x.letters !== letters || x.num === undefined) return
        if (x.num === Number(digits)) exact.push(i)
        else if (String(x.num).startsWith(digits)) prefix.push(i)
      })
      // Same number, several songs (e.g. "PEH1 Now, thank we all our God" and "PEH 001"): like EasyWorship,
      // a title that starts with exactly what was typed wins, then the number written as typed, then padded forms.
      const typedDigits = digits
      const rank = (i: number): number => {
        const t = this.index[i].title
        if (t.startsWith(q) && !/\d/.test(t[q.length] ?? '')) return 0
        const written = /^[a-z]{1,5}\s?(\d+)/.exec(t)?.[1]
        return written === typedDigits ? 1 : 2
      }
      exact.sort((a, b) => rank(a) - rank(b))
      prefix.sort((a, b) => this.index[a].num! - this.index[b].num!)
      if (exact.length + prefix.length > 0) return [...exact, ...prefix].slice(0, limit).map(hit)
    }

    if (/^[a-z]{1,5}$/.test(q)) {
      const letters = q.toUpperCase()
      const list = this.index.map((x, i) => [x, i] as const).filter(([x]) => x.letters === letters)
      if (list.length > 0) return list.sort((a, b) => a[0].num! - b[0].num!).slice(0, limit).map(([, i]) => hit(i))
    }

    const words = q.split(/\s+/)
    const starts: number[] = []
    const inTitle: number[] = []
    const inText: number[] = []
    this.index.forEach((x, i) => {
      if (x.title.startsWith(q)) starts.push(i)
      else if (words.every((w) => x.title.includes(w))) inTitle.push(i)
      else if (x.text.includes(q)) inText.push(i)
    })
    return [...starts, ...inTitle, ...inText].slice(0, limit).map(hit)
  }

  /**
   * Save a song typed (or edited) in SimPresenter. A new song gets source "user"; an edited song becomes
   * "user" too, so its changes survive the next EasyWorship import. Returns the song's id, or an error message.
   */
  save(input: { id?: string; title: string; text: string; footer?: string }): { id: string } | { error: string } {
    const title = String(input.title ?? '').trim().slice(0, 300)
    const text = String(input.text ?? '').replace(/\r\n?/g, '\n').trim().slice(0, 200_000)
    const footer = String(input.footer ?? '').trim().slice(0, 500) || undefined
    if (!title) return { error: 'Give the song a title.' }
    if (!text) return { error: 'Type or paste the words of the song.' }
    const old = input.id ? this.songs.find((s) => s.id === input.id) : undefined
    const song: StoredSong = { id: old?.id ?? randomUUID(), title, text, footer, code: codeOf(title), source: 'user' }
    this.write([song], null)
    this.songs = [...this.songs.filter((s) => s.id !== song.id), song].sort((a, b) => a.title.localeCompare(b.title))
    this.reindex()
    return { id: song.id }
  }

  delete(id: string): boolean {
    if (!this.songs.some((s) => s.id === id)) return false
    getDb().prepare('DELETE FROM songs WHERE id = ?').run(id)
    this.songs = this.songs.filter((s) => s.id !== id)
    this.reindex()
    return true
  }

  get(id: string): Item | null {
    const s = this.songs.find((x) => x.id === id)
    return s ? { id: s.id, title: s.title, text: s.text, kind: 'song', footer: s.footer, arrangement: '' } : null
  }

  /**
   * Import an EasyWorship profile folder (or any folder containing Songs.db and SongWords.db).
   * Songs replace any earlier EasyWorship import; chapters titled like "Psa 23 Twi" become a Twi Bible.
   */
  importEasyWorship(folder: string): string {
    const songsDb = findFile(folder, 'Songs.db')
    const wordsDb = findFile(folder, 'SongWords.db')
    if (!songsDb) return 'No Songs.db found in that folder. Choose the EasyWorship profile folder (e.g. “calvary media”).'
    if (!wordsDb)
      return 'Found Songs.db but not SongWords.db (the lyrics). If your EasyWorship export was downloaded in several zip parts, extract all parts into the same folder and try again.'

    const sdb = new DatabaseSync(songsDb, { readOnly: true })
    const wdb = new DatabaseSync(wordsDb, { readOnly: true })
    try {
      // Plain SELECTs only: EasyWorship's custom text collation isn't available outside EasyWorship.
      const rows = sdb.prepare('select rowid, title, author, copyright from song').all() as {
        rowid: number
        title: string
        author: string | null
        copyright: string | null
      }[]
      const getWords = wdb.prepare('select words from word where song_id = ?')

      const imported: StoredSong[] = []
      // Twi Bible: books[book-1][chapter-1][verse-1], plus the Twi book names from the slide headers.
      const books: string[][][] = Array.from({ length: 66 }, () => [])
      const bookNames: string[] = []
      let chapters = 0

      for (const r of rows) {
        const words = (getWords.get(r.rowid) as { words: string } | undefined)?.words
        if (!words) continue
        const slides = ewSlides(String(words))
        if (slides.length === 0) continue

        // "Psa 23 Twi", "1 Chr 1 Twi", and the odd one without a space: "Hos1 Twi".
        const twi = /^(.+?)\s*(\d+)\s+twi$/i.exec(r.title.trim())
        const book = twi ? findBook(twi[1]) : null
        if (twi && book) {
          const chapter: string[] = []
          for (const s of slides) {
            const head = /^(.*?)\s*(\d+):(\d+)\s*\((?:twi)\)\s*$/i.exec(s.lines[0] ?? '')
            if (head) {
              if (!bookNames[book - 1]) bookNames[book - 1] = head[1].trim()
              chapter[Number(head[3]) - 1] = s.lines.slice(1).join(' ')
            } else if (chapter.length > 0) {
              chapter[chapter.length - 1] += ' ' + s.lines.join(' ') // a verse that ran onto a second slide
            }
          }
          books[book - 1][Number(twi[2]) - 1] = Array.from(chapter, (v) => v ?? '')
          chapters++
          continue
        }

        const footer = [r.author, r.copyright].filter((x) => x && x.trim()).join(' · ') || undefined
        imported.push({ id: randomUUID(), title: r.title.trim(), text: slidesToSongText(slides), footer, code: codeOf(r.title), source: 'easyworship' })
      }

      // Songs typed or edited here win over EasyWorship's copy with the same title.
      const own = new Set(this.songs.filter((s) => s.source === 'user').map((s) => fold(s.title)))
      const kept = imported.filter((s) => !own.has(fold(s.title)))
      this.write(kept, 'easyworship')
      this.songs = [...this.songs.filter((s) => s.source !== 'easyworship'), ...kept].sort((a, b) => a.title.localeCompare(b.title))
      this.reindex()

      let bibleNote = ''
      if (chapters > 0) {
        saveBible(
          {
            id: 'TWI',
            name: 'Twi Bible (from EasyWorship)',
            books: books.map((b) => Array.from(b, (c) => c ?? [])),
            bookNames: Array.from({ length: 66 }, (_, i) => bookNames[i] ?? '')
          },
          'easyworship'
        )
        bibleNote = ` The Twi Bible (${chapters} chapters) is now in the Bible tab as “TWI”.`
      }
      const skipped = imported.length - kept.length
      const ownNote = skipped ? ` Kept your own version of ${skipped} song${skipped === 1 ? '' : 's'} with the same title.` : ''
      return `Imported ${kept.length} songs from EasyWorship.${ownNote}${bibleNote}`
    } finally {
      sdb.close()
      wdb.close()
    }
  }
}

/** Find a file by name under a folder, preferring EasyWorship's live "Databases\Data" copy over archives. */
function findFile(folder: string, name: string): string | null {
  const found: string[] = []
  const walk = (dir: string, depth: number): void => {
    if (depth > 6) return
    let entries: string[]
    try {
      entries = readdirSync(dir)
    } catch {
      return
    }
    for (const e of entries) {
      const p = join(dir, e)
      if (e.toLowerCase() === name.toLowerCase()) found.push(p)
      else {
        try {
          if (statSync(p).isDirectory()) walk(p, depth + 1)
        } catch {
          // unreadable entry
        }
      }
    }
  }
  if (existsSync(folder)) walk(folder, 0)
  const live = found.filter((p) => /[\\/]Databases[\\/]Data[\\/]/i.test(p))
  const pick = (live.length ? live : found).sort((a, b) => statSync(b).size - statSync(a).size)
  return pick[0] ?? null
}
