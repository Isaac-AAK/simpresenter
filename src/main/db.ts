import { app } from 'electron'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

/**
 * The app's data store: one SQLite file, `stage-app.db`, in the app's data folder.
 *
 *  kv            the show (service, library, settings, timers…) as JSON, plus a backup copy
 *  songs         the song database (EasyWorship imports), with search keys like PTH12
 *  translations  Bible translations (name, book names in their own language)
 *  verses        every verse of every translation
 *
 * WAL mode keeps writes fast and safe if the PC loses power mid-service.
 */

const SCHEMA_VERSION = 1

let db: DatabaseSync | null = null

export const dbPath = (): string => join(app.getPath('userData'), 'stage-app.db')

export function getDb(): DatabaseSync {
  if (db) return db
  db = new DatabaseSync(dbPath())
  db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON;')
  migrate(db)
  return db
}

function migrate(d: DatabaseSync): void {
  const version = (d.prepare('PRAGMA user_version').get() as { user_version: number }).user_version
  if (version < 1) {
    d.exec(`
      CREATE TABLE IF NOT EXISTS kv (
        key     TEXT PRIMARY KEY,
        value   TEXT NOT NULL,
        updated INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS songs (
        id           TEXT PRIMARY KEY,
        title        TEXT NOT NULL,
        text         TEXT NOT NULL,
        footer       TEXT,
        code         TEXT,            -- search key, e.g. PTH12
        source       TEXT NOT NULL,   -- 'easyworship', 'user', …
        created      INTEGER NOT NULL,
        updated      INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS songs_code ON songs(code);
      CREATE INDEX IF NOT EXISTS songs_source ON songs(source);

      CREATE TABLE IF NOT EXISTS translations (
        id         TEXT PRIMARY KEY,  -- KJV, ASV, TWI…
        name       TEXT NOT NULL,
        book_names TEXT,              -- JSON array of 66 names in the translation's language, or NULL
        source     TEXT NOT NULL      -- 'bundled', 'import', 'easyworship'
      );

      CREATE TABLE IF NOT EXISTS verses (
        translation TEXT NOT NULL REFERENCES translations(id) ON DELETE CASCADE,
        book        INTEGER NOT NULL,
        chapter     INTEGER NOT NULL,
        verse       INTEGER NOT NULL,
        text        TEXT NOT NULL,
        PRIMARY KEY (translation, book, chapter, verse)
      ) WITHOUT ROWID;
    `)
  }
  if (version !== SCHEMA_VERSION) d.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`)
}

/** Run several writes as one all-or-nothing step. */
export function transaction<T>(fn: () => T): T {
  const d = getDb()
  d.exec('BEGIN')
  try {
    const result = fn()
    d.exec('COMMIT')
    return result
  } catch (e) {
    d.exec('ROLLBACK')
    throw e
  }
}

export function kvGet(key: string): string | null {
  const row = getDb().prepare('SELECT value FROM kv WHERE key = ?').get(key) as { value: string } | undefined
  return row?.value ?? null
}

export function kvSet(key: string, value: string): void {
  getDb()
    .prepare('INSERT INTO kv (key, value, updated) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated = excluded.updated')
    .run(key, value, Date.now())
}

/** Copy the whole database to another file (a consistent snapshot, even while the app is running). */
export function backupTo(path: string): void {
  const d = getDb()
  d.exec('PRAGMA wal_checkpoint(TRUNCATE)')
  d.prepare('VACUUM INTO ?').run(path)
}

export interface DbStats {
  path: string
  sizeBytes: number
  songs: number
  translations: { id: string; name: string; verses: number }[]
}

export function stats(): DbStats {
  const d = getDb()
  const page = d.prepare('SELECT page_count * page_size AS size FROM pragma_page_count(), pragma_page_size()').get() as { size: number }
  const songs = (d.prepare('SELECT COUNT(*) AS n FROM songs').get() as { n: number }).n
  const translations = d
    .prepare('SELECT t.id, t.name, (SELECT COUNT(*) FROM verses v WHERE v.translation = t.id) AS verses FROM translations t ORDER BY t.id')
    .all() as { id: string; name: string; verses: number }[]
  return { path: dbPath(), sizeBytes: page.size, songs, translations }
}

export function closeDb(): void {
  if (!db) return
  try {
    db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
  } finally {
    db.close()
    db = null
  }
}
