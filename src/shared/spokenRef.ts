// Bible references as people say them ("John chapter three verse sixteen", "First Corinthians thirteen four to seven"):
// finding them in what the speech model heard.

import { BOOK_NAMES, formatReference, type ParsedRef } from './bibleRef'

// Not "one/two/three John" in words: "turn to John" can be heard as "two John". ("2 John" in digits is fine.)
const ORDINALS: Record<string, string[]> = {
  '1': ['first', '1st'],
  '2': ['second', '2nd'],
  '3': ['third', '3rd']
}

/** Other ways a book is said, besides its name. */
const EXTRA: Record<string, string[]> = {
  Psalms: ['psalm'],
  'Song of Solomon': ['song of songs', 'songs of solomon'],
  Revelation: ['revelations', 'the revelation'],
  Acts: ['acts of the apostles', 'the acts'],
  Ecclesiastes: ['ecclesiastics'],
  Philippians: ['philippines'], // what the recogniser often hears
  Lamentations: ['lamentation']
}

/** Every spoken form of every book, lower case → book number (1-66). */
export const SPOKEN_BOOKS: Map<string, number> = (() => {
  const map = new Map<string, number>()
  BOOK_NAMES.forEach((name, i) => {
    const forms = [name, ...(EXTRA[name] ?? [])]
    for (const form of forms) {
      const m = /^([1-3]) (.+)$/.exec(form)
      if (m) for (const o of [m[1], ...ORDINALS[m[1]]]) map.set(`${o} ${m[2]}`.toLowerCase(), i + 1)
      else map.set(form.toLowerCase(), i + 1)
    }
  })
  return map
})()

const UNITS = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine']
const TEENS = ['ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen']
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety']

/** The longest chapter (Psalm 119) has 176 verses; no chapter or verse number is higher. */
export const MAX_NUMBER = 176

const WORD_VALUE = new Map<string, number>()
UNITS.forEach((w, i) => w && WORD_VALUE.set(w, i))
TEENS.forEach((w, i) => WORD_VALUE.set(w, 10 + i))
TENS.forEach((w, i) => w && WORD_VALUE.set(w, i * 10))

/**
 * Read numbers from words, greedily: "three sixteen" → [3, 16], "twenty three" → [23],
 * "one hundred and nineteen one" → [119, 1]. `hundredsShort` reads "one nineteen" as 119
 * (only the Psalms have chapters over 100, and Psalm 119 has verses over 100).
 */
export function readNumbers(words: string[], hundredsShort = false): number[] {
  const out: number[] = []
  let i = 0
  const two = (): number | null => {
    // a number below 100 at words[i]
    const w = words[i]
    const v = WORD_VALUE.get(w)
    if (v === undefined) {
      if (/^\d+$/.test(w)) {
        i++
        return Number(w)
      }
      return null
    }
    i++
    if (v >= 20 && v % 10 === 0) {
      const u = WORD_VALUE.get(words[i])
      if (u !== undefined && u > 0 && u < 10) {
        i++
        return v + u
      }
    }
    return v
  }
  while (i < words.length) {
    const w = words[i]
    if ((w === 'one' || w === 'a') && words[i + 1] === 'hundred') {
      i += 2
      if (words[i] === 'and') i++
      const rest = i < words.length && WORD_VALUE.has(words[i]) ? two() : 0
      out.push(100 + (rest ?? 0))
      continue
    }
    if (hundredsShort && w === 'one' && i + 1 < words.length) {
      // "one nineteen" → 119 (a following unit like "one two" stays 1, 2)
      const next = WORD_VALUE.get(words[i + 1])
      if (next !== undefined && next >= 10) {
        i++
        out.push(100 + (two() ?? 0))
        continue
      }
    }
    const n = two()
    if (n === null) {
      i++ // a word we don't count with ("chapter", "verse", "to")
      continue
    }
    out.push(n)
  }
  return out
}

export interface HeardRef extends ParsedRef {
  /** "John 3:16-18" */
  label: string
}

/** Words that can sit between the numbers of a reference: "chapter 3 verse 16", "4 to 7", "5 and 6". */
const LINKS = new Set(['chapter', 'chapters', 'verse', 'verses', 'vs', 'v', 'and', 'to', 'through', 'thru', 'till', 'until', 'colon', 'from'])

export interface FoundRef extends HeardRef {
  /** Where it was found, as a word position in the text (to tell a reference cut off at the end of what's heard so far). */
  endWord: number
  /** Words in the text. */
  words: number
  /** A "verse 31" on its own, read against a reference from earlier speech (not this text). */
  fromContext?: boolean
}

/** Tokens of transcribed speech: "John 3:16-18," → john 3 16 18. "1st"/"2nd" stay as they are (they're book prefixes). */
const writtenTokens = (text: string): string[] =>
  text
    .toLowerCase()
    .replace(/(\d)\s*[:.–—-]\s*(?=\d)/g, '$1 ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)

/** The numbers right after position `at`: only number words, digits and LINKS words, stopping at anything else. */
function numbersAt(words: string[], at: number, hundredsShort: boolean): { nums: number[]; end: number } {
  let end = at
  while (end < words.length && (LINKS.has(words[end]) || WORD_VALUE.has(words[end]) || /^\d+$/.test(words[end]) || words[end] === 'hundred' || words[end] === 'a')) {
    // "a" only counts in "a hundred"
    if (words[end] === 'a' && words[end + 1] !== 'hundred') break
    end++
  }
  // Trailing link words ("Psalm 23 and the Lord…") aren't part of it.
  while (end > at && LINKS.has(words[end - 1])) end--
  const nums = readNumbers(words.slice(at, end), hundredsShort).filter((n) => n >= 1 && n <= MAX_NUMBER)
  return { nums, end }
}

/**
 * Every Bible reference in transcribed speech, in order: "turn to John 3:16, for God so loved…",
 * "First Corinthians thirteen four to seven", "Romans 8:28 … drop down to verse 31" (a "verse 31" on its own
 * belongs to the reference before it, or to `previous`).
 */
export function readReferences(text: string, previous?: ParsedRef | null): FoundRef[] {
  const words = writtenTokens(text)
  const found: FoundRef[] = []
  let last: ParsedRef | null = previous ?? null
  let lastFromContext = !!previous
  let i = 0
  while (i < words.length) {
    // The longest book name starting here ("first john" beats "john").
    let book = 0
    let len = 0
    for (let l = Math.min(5, words.length - i); l >= 1; l--) {
      const b = SPOKEN_BOOKS.get(words.slice(i, i + l).join(' '))
      if (b) {
        book = b
        len = l
        break
      }
    }
    let ref: ParsedRef | null = null
    let fromContext = false
    let end = i + 1
    if (book) {
      const r = numbersAt(words, i + len, book === 19)
      // More numbers than a reference has ("3:13-13:30") is a garbled reading: skip it.
      if (r.nums.length > 3) end = r.end
      else if (r.nums.length > 0) {
        const [chapter, verseStart, verseEnd] = r.nums
        ref = { book, chapter }
        if (verseStart !== undefined) {
          ref.verseStart = verseStart
          ref.verseEnd = verseEnd !== undefined && verseEnd > verseStart ? verseEnd : verseStart
        }
        end = r.end
      } else end = i + len
    } else if ((words[i] === 'verse' || words[i] === 'verses') && last) {
      const r = numbersAt(words, i + 1, last.book === 19 && last.chapter === 119)
      if (r.nums.length > 0 && r.nums.length <= 2) {
        const [verseStart, verseEnd] = r.nums
        ref = { book: last.book, chapter: last.chapter, verseStart, verseEnd: verseEnd !== undefined && verseEnd > verseStart ? verseEnd : verseStart }
        fromContext = lastFromContext
      }
      if (r.nums.length > 0) end = r.end
    }
    if (ref) {
      found.push({ ...ref, label: formatReference(ref.book, ref.chapter, ref.verseStart, ref.verseEnd), endWord: end, words: words.length, ...(fromContext ? { fromContext } : {}) })
      last = ref
      lastFromContext = fromContext
    }
    i = end
  }
  return found
}
