// Bible references as people say them ("John chapter three verse sixteen", "First Corinthians thirteen four to seven"):
// the phrases the speech grammar listens for, and turning what was recognised back into a reference.

import { BOOK_NAMES, formatReference, type ParsedRef } from './bibleRef'

// Not "one/two/three John": "turn to John" is heard as "two John".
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
      if (m) for (const o of ORDINALS[m[1]]) map.set(`${o} ${m[2]}`.toLowerCase(), i + 1)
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

function below100(n: number): string {
  if (n < 10) return UNITS[n]
  if (n < 20) return TEENS[n - 10]
  return TENS[Math.floor(n / 10)] + (n % 10 ? ` ${UNITS[n % 10]}` : '')
}

/** Ways to say n (1-176): "sixteen", "one hundred nineteen", "one hundred and nineteen", "one nineteen". */
export function numberPhrases(n: number): string[] {
  if (n < 100) return [below100(n)]
  const rest = n - 100
  if (rest === 0) return ['one hundred', 'a hundred']
  const forms = [`one hundred ${below100(rest)}`, `one hundred and ${below100(rest)}`, `a hundred and ${below100(rest)}`]
  // "Psalm one nineteen". (Not "one oh five": it made "one nine" sound like 108.)
  if (rest >= 10) forms.push(`one ${below100(rest)}`)
  return forms
}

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

const tokens = (text: string): string[] =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)

/**
 * Find a Bible reference in recognised words, e.g. "turn with me to john chapter three verse sixteen".
 * "verse seventeen" on its own is read against `previous` (the last reference heard), if given.
 */
export function readSpokenReference(text: string, previous?: ParsedRef | null): HeardRef | null {
  const words = tokens(text)
  // The longest book name that appears (so "first john" beats "john").
  let best: { at: number; len: number; book: number } | null = null
  for (let at = 0; at < words.length; at++) {
    for (let len = Math.min(5, words.length - at); len >= 1; len--) {
      const book = SPOKEN_BOOKS.get(words.slice(at, at + len).join(' '))
      if (book && (!best || len > best.len)) best = { at, len, book }
      if (book) break
    }
  }
  let ref: ParsedRef | null = null
  if (best) {
    const rest = words.slice(best.at + best.len)
    const nums = readNumbers(rest, best.book === 19).filter((n) => n >= 1 && n <= MAX_NUMBER)
    if (nums.length === 0) return null
    const [chapter, verseStart, verseEnd] = nums
    ref = { book: best.book, chapter }
    if (verseStart !== undefined) {
      ref.verseStart = verseStart
      ref.verseEnd = verseEnd !== undefined && verseEnd > verseStart ? verseEnd : verseStart
    }
  } else if (previous) {
    const at = words.findIndex((w) => w === 'verse' || w === 'verses')
    if (at < 0) return null
    // In Psalm 119 (the only chapter with verses over 100) "verse one nineteen" is 119, as in a full reference.
    const psalm119 = previous.book === 19 && previous.chapter === 119
    const nums = readNumbers(words.slice(at + 1), psalm119).filter((n) => n >= 1 && n <= MAX_NUMBER)
    if (nums.length === 0) return null
    const [verseStart, verseEnd] = nums
    ref = { book: previous.book, chapter: previous.chapter, verseStart, verseEnd: verseEnd !== undefined && verseEnd > verseStart ? verseEnd : verseStart }
  }
  if (!ref) return null
  return { ...ref, label: formatReference(ref.book, ref.chapter, ref.verseStart, ref.verseEnd) }
}

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;')

/**
 * SRGS grammar for Windows speech recognition: a reference anywhere in what's said
 * (the GARBAGE rule soaks up the rest of the sentence), or "verse N" on its own.
 */
export function referenceGrammar(): string {
  const items = (list: string[]): string => list.map((p) => `<item>${esc(p)}</item>`).join('')
  const numbers: string[] = []
  for (let n = 1; n <= MAX_NUMBER; n++) numbers.push(...numberPhrases(n))
  return `<?xml version="1.0" encoding="UTF-8"?>
<grammar version="1.0" xml:lang="en-US" root="main" mode="voice" xmlns="http://www.w3.org/2001/06/grammar">
  <rule id="main" scope="public">
    <item repeat="0-1"><ruleref special="GARBAGE"/></item>
    <one-of>
      <item><ruleref uri="#reference"/></item>
      <item><ruleref uri="#verseOnly"/></item>
    </one-of>
    <item repeat="0-1"><ruleref special="GARBAGE"/></item>
  </rule>
  <rule id="reference">
    <ruleref uri="#book"/>
    <item repeat="0-1">chapter</item>
    <ruleref uri="#number"/>
    <item repeat="0-1">
      <item repeat="0-1"><one-of><item>verse</item><item>verses</item><item>and verse</item></one-of></item>
      <ruleref uri="#number"/>
      <item repeat="0-1"><one-of><item>to</item><item>through</item><item>and</item><item>to verse</item></one-of><ruleref uri="#number"/></item>
    </item>
  </rule>
  <rule id="verseOnly">
    <one-of><item>verse</item><item>verses</item></one-of>
    <ruleref uri="#number"/>
    <item repeat="0-1"><one-of><item>to</item><item>through</item><item>and</item></one-of><ruleref uri="#number"/></item>
  </rule>
  <rule id="book"><one-of>${items([...SPOKEN_BOOKS.keys()])}</one-of></rule>
  <rule id="number"><one-of>${items(numbers)}</one-of></rule>
</grammar>
`
}
