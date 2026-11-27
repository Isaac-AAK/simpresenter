// Bible book names and a forgiving reference parser.

/** Canonical names, in order (index + 1 = book number), with extra accepted abbreviations. */
const BOOKS: [string, string[]][] = [
  ['Genesis', ['gen', 'ge', 'gn']],
  ['Exodus', ['exo', 'ex', 'exod']],
  ['Leviticus', ['lev', 'le', 'lv']],
  ['Numbers', ['num', 'nu', 'nm', 'nb']],
  ['Deuteronomy', ['deut', 'deu', 'dt']],
  ['Joshua', ['josh', 'jos', 'jsh']],
  ['Judges', ['judg', 'jdg', 'jg', 'jdgs']],
  ['Ruth', ['rth', 'ru']],
  ['1 Samuel', ['1sam', '1sa', '1sm', '1s']],
  ['2 Samuel', ['2sam', '2sa', '2sm', '2s']],
  ['1 Kings', ['1kgs', '1ki', '1kin', '1k']],
  ['2 Kings', ['2kgs', '2ki', '2kin', '2k']],
  ['1 Chronicles', ['1chron', '1chr', '1ch']],
  ['2 Chronicles', ['2chron', '2chr', '2ch']],
  ['Ezra', ['ezr']],
  ['Nehemiah', ['neh', 'ne']],
  ['Esther', ['esth', 'est', 'es']],
  ['Job', ['jb']],
  ['Psalms', ['psalm', 'ps', 'psa', 'pss', 'psm']],
  ['Proverbs', ['prov', 'pro', 'prv', 'pr']],
  ['Ecclesiastes', ['eccl', 'ecc', 'ec', 'qoh']],
  ['Song of Solomon', ['song', 'sos', 'so', 'songofsongs', 'canticles', 'sng']],
  ['Isaiah', ['isa', 'is']],
  ['Jeremiah', ['jer', 'je', 'jr']],
  ['Lamentations', ['lam', 'la']],
  ['Ezekiel', ['ezek', 'eze', 'ezk']],
  ['Daniel', ['dan', 'da', 'dn']],
  ['Hosea', ['hos', 'ho']],
  ['Joel', ['jl']],
  ['Amos', ['am']],
  ['Obadiah', ['obad', 'ob']],
  ['Jonah', ['jnh', 'jon']],
  ['Micah', ['mic', 'mc']],
  ['Nahum', ['nah', 'na']],
  ['Habakkuk', ['hab', 'hb']],
  ['Zephaniah', ['zeph', 'zep', 'zp']],
  ['Haggai', ['hag', 'hg']],
  ['Zechariah', ['zech', 'zec', 'zc']],
  ['Malachi', ['mal', 'ml']],
  ['Matthew', ['matt', 'mat', 'mt']],
  ['Mark', ['mrk', 'mar', 'mk', 'mr']],
  ['Luke', ['luk', 'lk']],
  ['John', ['jn', 'jhn', 'joh']],
  ['Acts', ['act', 'ac']],
  ['Romans', ['rom', 'ro', 'rm']],
  ['1 Corinthians', ['1cor', '1co']],
  ['2 Corinthians', ['2cor', '2co']],
  ['Galatians', ['gal', 'ga']],
  ['Ephesians', ['eph', 'ephes']],
  ['Philippians', ['phil', 'php', 'pp']],
  ['Colossians', ['col', 'co']],
  ['1 Thessalonians', ['1thess', '1thes', '1th']],
  ['2 Thessalonians', ['2thess', '2thes', '2th']],
  ['1 Timothy', ['1tim', '1ti']],
  ['2 Timothy', ['2tim', '2ti']],
  ['Titus', ['tit', 'ti']],
  ['Philemon', ['philem', 'phm', 'pm']],
  ['Hebrews', ['heb']],
  ['James', ['jas', 'jm']],
  ['1 Peter', ['1pet', '1pe', '1pt', '1p']],
  ['2 Peter', ['2pet', '2pe', '2pt', '2p']],
  ['1 John', ['1jn', '1jhn', '1joh', '1j']],
  ['2 John', ['2jn', '2jhn', '2joh', '2j']],
  ['3 John', ['3jn', '3jhn', '3joh', '3j']],
  ['Jude', ['jud', 'jd']],
  ['Revelation', ['rev', 're', 'revelations', 'apocalypse']]
]

export const BOOK_NAMES = BOOKS.map(([name]) => name)

const norm = (s: string): string =>
  s
    .toLowerCase()
    .replace(/^(i{1,3})\s+/, (_m, r: string) => String(r.length)) // "ii kings" → "2kings"
    .replace(/^(first|1st)\s*/, '1')
    .replace(/^(second|2nd)\s*/, '2')
    .replace(/^(third|3rd)\s*/, '3')
    .replace(/[\s.]/g, '')

const LOOKUP = new Map<string, number>()
BOOKS.forEach(([name, abbrevs], i) => {
  for (const key of [name, ...abbrevs]) LOOKUP.set(norm(key), i + 1)
})

/** Book number (1-66) for a name or abbreviation; also accepts unambiguous prefixes ("phili" → Philippians). */
export function findBook(text: string): number | null {
  const key = norm(text)
  if (!key) return null
  const exact = LOOKUP.get(key)
  if (exact) return exact
  const matches = new Set<number>()
  for (const [k, n] of LOOKUP) if (k.startsWith(key)) matches.add(n)
  return matches.size === 1 ? [...matches][0] : null
}

export interface ParsedRef {
  book: number
  chapter: number
  /** Omitted = whole chapter. */
  verseStart?: number
  verseEnd?: number
  /** For ranges across chapters, e.g. John 3:16-4:2. */
  chapterEnd?: number
}

/**
 * Parse references like "John 3:16", "jn 3 16-18", "1 cor 13:4-7", "ps 23", "Rom 8:28-9:1", "1jn1:9".
 * Returns null if the text doesn't look like a reference.
 */
export function parseReference(input: string): ParsedRef | null {
  const m = /^\s*([1-3]?\s*[a-z][a-z\s.]*?)\s*(\d+)(?:\s*[:.\s]\s*(\d+))?(?:\s*[-–]\s*(\d+)(?:\s*[:.]\s*(\d+))?)?\s*$/i.exec(input)
  if (!m) return null
  const book = findBook(m[1])
  if (!book) return null
  const chapter = Number(m[2])
  if (!m[3]) {
    // "ps 23" or "ps 23-24"(chapters): treat a dash after a bare chapter as a chapter range start only
    return { book, chapter }
  }
  const verseStart = Number(m[3])
  if (m[5]) return { book, chapter, verseStart, chapterEnd: Number(m[4]), verseEnd: Number(m[5]) }
  return { book, chapter, verseStart, verseEnd: m[4] ? Number(m[4]) : verseStart }
}

/** "John 3:16-18", "Psalms 23", "John 3:16-4:2". */
export function formatReference(book: number, chapter: number, verseStart?: number, verseEnd?: number, chapterEnd?: number): string {
  const name = BOOK_NAMES[book - 1] ?? '?'
  if (verseStart === undefined) return `${name} ${chapter}`
  if (chapterEnd !== undefined && chapterEnd !== chapter) return `${name} ${chapter}:${verseStart}-${chapterEnd}:${verseEnd}`
  if (verseEnd === undefined || verseEnd === verseStart) return `${name} ${chapter}:${verseStart}`
  return `${name} ${chapter}:${verseStart}-${verseEnd}`
}
