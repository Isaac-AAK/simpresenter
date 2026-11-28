import type { Verse } from '../../../shared/types'
import { dispatch } from '../common/show'

/* Putting scripture live, shared by the Bible tab and the verses heard while listening. */

const SUPERSCRIPT = '⁰¹²³⁴⁵⁶⁷⁸⁹'
export const sup = (n: number): string => String(n).replace(/\d/g, (d) => SUPERSCRIPT[Number(d)])

export const remember = (key: string, value?: string): string | null => {
  try {
    if (value !== undefined) localStorage.setItem(key, value)
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

export type PerSlide = 'auto' | '1' | '2' | '3'

/** Group verses into slides: a fixed number each, or "auto" packs short verses together up to ~260 characters. */
export function buildSlides(verses: Verse[], perSlide: PerSlide, numbers: boolean): string[] {
  const text = (v: Verse): string => (numbers ? `${sup(v.verse)}${v.text}` : v.text)
  const slides: string[] = []
  let group: Verse[] = []
  const flush = (): void => {
    if (group.length) slides.push(group.map(text).join(' '))
    group = []
  }
  for (const v of verses) {
    if (perSlide === 'auto') {
      const len = group.reduce((n, g) => n + g.text.length, 0)
      if (group.length && len + v.text.length > 260) flush()
    } else if (group.length >= Number(perSlide)) flush()
    group.push(v)
  }
  flush()
  return slides
}

/** The Bible tab's current choices (translation, verses per slide, verse numbers). */
export function scriptureSettings(): { tr: string; perSlide: PerSlide; numbers: boolean } {
  return {
    tr: remember('bible-tr') ?? 'KJV',
    perSlide: (remember('bible-per') as PerSlide) ?? 'auto',
    numbers: remember('bible-num') !== '0'
  }
}

/** Ask the Bible tab to open a reference (and show it there), e.g. after a heard verse went live. */
export const BIBLE_OPEN_EVENT = 'stage-bible-open'
export function openInBibleTab(reference: string): void {
  // Saved first, so the Bible tab shows it even if it isn't open right now (it reads this when it opens).
  remember('bible-q', reference)
  window.dispatchEvent(new CustomEvent(BIBLE_OPEN_EVENT, { detail: reference }))
}

/** Look a reference up in the Bible tab's translation and put it live. Returns an error message, or null. */
export async function putScriptureLive(reference: string): Promise<string | null> {
  const { tr, perSlide, numbers } = scriptureSettings()
  const found = await window.stage.bibleLookup(reference, tr)
  if (typeof found === 'string') return found
  if (found.verses.length === 0) return `Nothing found for ${reference}.`
  const label = `${found.reference} (${tr})`
  const slides = buildSlides(found.verses, perSlide, numbers)
  dispatch({ type: 'showScripture', item: { title: label, text: slides.join('\n\n'), footer: label } })
  openInBibleTab(reference)
  return null
}
