import type { ParsedRef } from '../shared/bibleRef'
import { readReferences, type FoundRef } from '../shared/spokenRef'
import type { Heard } from './verseEar'

/** A "verse 17" on its own is read against the last reference heard, if it was this recent. */
const CONTEXT_MS = 10 * 60_000
/** Below this the model was mostly guessing (noise, mumbling): don't suggest anything from it. */
const MIN_CONFIDENCE = 0.35
/** At or above this a reference can go live by itself (with "Auto go live" on). */
const SURE_CONFIDENCE = 0.6

export interface FoundVerse {
  label: string
  ref: FoundRef
  /** Heard clearly enough to put live without a click. */
  sure: boolean
  confidence: number
}

/**
 * Speech cut off mid-word sometimes sends the model round in a loop: "verse 60-60-60-60…", or the same sentence
 * twice. Keep the text up to where it starts repeating itself.
 */
export function withoutRepeats(text: string): string {
  const parts = text.split(/(\s+|[-,.:;!?"]+)/)
  const words: { word: string; end: number }[] = []
  let at = 0
  for (const p of parts) {
    at += p.length
    if (/[a-z0-9]/i.test(p)) words.push({ word: p.toLowerCase(), end: at })
  }
  for (let i = 0; i < words.length; i++) {
    for (let len = 1; len <= 15 && i + 2 * len <= words.length; len++) {
      let same = true
      for (let k = 0; k < len && same; k++) same = words[i + k].word === words[i + len + k].word
      // One word said twice is normal speech ("holy, holy"); three times in a row, or a phrase twice, is a loop.
      if (same && (len > 1 || words[i + 2]?.word === words[i].word)) return text.slice(0, words[i + len - 1].end)
    }
  }
  return text
}

/**
 * Turns what was heard (see VerseEar) into Bible references worth suggesting.
 *  - Only real passages: "Nahum 26" doesn't exist, so it was misheard.
 *  - While a stretch of speech is still going on, a reference right at the end of what's been heard so far may be
 *    cut short ("John 3" before "verse 16" arrives), so it waits until a couple more words follow it.
 *  - "Sure" (may go live by itself) needs a verse, a confident reading, and either the finished stretch or two
 *    readings in a row that agree. A whole chapter is only ever suggested.
 */
export class VerseFinder {
  private last: { ref: ParsedRef; at: number } | null = null
  /** How many partial readings of the current stretch each reference has appeared in. */
  private sightings = new Map<string, number>()

  constructor(
    private exists: (ref: FoundRef) => boolean,
    private now: () => number = Date.now
  ) {}

  find(heard: Heard): FoundVerse[] {
    const confidence = heard.confidence ?? 0.7
    const out: FoundVerse[] = []
    if (confidence >= MIN_CONFIDENCE) {
      const now = this.now()
      const previous = this.last && now - this.last.at < CONTEXT_MS ? this.last.ref : null
      const counted = new Set<string>()
      for (const ref of readReferences(withoutRepeats(heard.text), previous)) {
        const after = ref.words - ref.endWord
        if (!heard.final && after < (ref.verseStart !== undefined ? 2 : 3)) continue
        if (!this.exists(ref) || counted.has(ref.label)) continue
        counted.add(ref.label)
        const seen = (this.sightings.get(ref.label) ?? 0) + 1
        if (!heard.final) this.sightings.set(ref.label, seen)
        // A lone "verse 6" that leans on an earlier sentence is only suggested: if the book was misheard, the earlier
        // reference is the wrong one ("Hebrews 11 and verse 1" heard without "Hebrews" isn't Matthew 6:1).
        const sure = ref.verseStart !== undefined && !ref.fromContext && confidence >= SURE_CONFIDENCE && (heard.final || seen >= 2)
        out.push({ label: ref.label, ref, sure, confidence })
        this.last = { ref, at: now }
      }
    }
    if (heard.final) this.sightings.clear()
    return out
  }
}
