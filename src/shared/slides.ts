import type { Item, ShowState, Slide } from './types'

const splitSlides = (text: string): string[] =>
  text
    .split(/\n\s*\n/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0)

interface Section {
  name: string | undefined
  slides: string[]
}

/** Split song text into sections on `[Verse 1]`-style heading lines. */
export function songSections(text: string): Section[] {
  const sections: Section[] = []
  let name: string | undefined
  let body: string[] = []
  const flush = (): void => {
    const slides = splitSlides(body.join('\n'))
    if (slides.length > 0 || name) sections.push({ name, slides })
    body = []
  }
  for (const line of text.replace(/\r\n/g, '\n').split('\n')) {
    const heading = /^\s*\[(.+?)\]\s*$/.exec(line)
    if (heading) {
      flush()
      name = heading[1].trim()
    } else {
      body.push(line)
    }
  }
  flush()
  return sections
}

/** Short code for a section name: "Verse 1" → V1, "Pre-Chorus" → PC, "Chorus" → C. */
export function sectionCode(name: string): string {
  const num = /(\d+)\s*$/.exec(name)?.[1] ?? ''
  const words = name.replace(/\d+\s*$/, '').split(/[\s-]+/).filter(Boolean)
  return words.map((w) => w[0].toUpperCase()).join('') + num
}

/** Song slides in arrangement order (or written order when there's no arrangement). */
function songSlides(item: Item): Slide[] {
  const sections = songSections(item.text)
  let order = sections
  const tokens = (item.arrangement ?? '').split(/[\s,]+/).filter(Boolean)
  if (tokens.length > 0) {
    const find = (token: string): Section | undefined => {
      const t = token.toLowerCase().replace(/\s/g, '')
      return sections.find(
        (s) => s.name && (sectionCode(s.name).toLowerCase() === t || s.name.toLowerCase().replace(/\s/g, '') === t)
      )
    }
    const arranged = tokens.map(find).filter((s): s is Section => !!s)
    if (arranged.length > 0) order = arranged
  }
  return order.flatMap((s) => s.slides.map((text) => ({ text, label: s.name })))
}

/** The slides of an item, whatever its kind. */
export function slidesOf(item: Item): Slide[] {
  switch (item.kind) {
    case 'images':
      return (item.images ?? []).map((image, i) => ({ text: '', image, label: `Slide ${i + 1}`, notes: item.notes?.[i] || undefined }))
    case 'song':
      return songSlides(item)
    default:
      return splitSlides(item.text.replace(/\r\n/g, '\n')).map((text) => ({ text }))
  }
}

export interface SlideRef {
  item: Item
  index: number
  slide: Slide
}

/** The slide currently live, or null when nothing is live. */
export function currentSlide(state: ShowState): SlideRef | null {
  const item = state.items.find((i) => i.id === state.live.itemId)
  if (!item) return null
  const slide = slidesOf(item)[state.live.slideIndex]
  return slide ? { item, index: state.live.slideIndex, slide } : null
}

/** The slide after `ref`, moving on to the next item in the service when an item ends. */
export function slideAfter(state: ShowState, ref: SlideRef | null): SlideRef | null {
  if (!ref) return null
  const slides = slidesOf(ref.item)
  if (ref.index + 1 < slides.length) return { item: ref.item, index: ref.index + 1, slide: slides[ref.index + 1] }
  const pos = state.items.findIndex((i) => i.id === ref.item.id)
  for (let p = pos + 1; p < state.items.length; p++) {
    const next = slidesOf(state.items[p])
    if (next.length > 0) return { item: state.items[p], index: 0, slide: next[0] }
  }
  return null
}

/** The slide before `ref`, moving back to the previous item's last slide when needed. */
export function slideBefore(state: ShowState, ref: SlideRef | null): SlideRef | null {
  if (!ref) return null
  const slides = slidesOf(ref.item)
  if (ref.index > 0) return { item: ref.item, index: ref.index - 1, slide: slides[ref.index - 1] }
  const pos = state.items.findIndex((i) => i.id === ref.item.id)
  for (let p = pos - 1; p >= 0; p--) {
    const prev = slidesOf(state.items[p])
    if (prev.length > 0) return { item: state.items[p], index: prev.length - 1, slide: prev[prev.length - 1] }
  }
  return null
}
