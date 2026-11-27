// Reader for EasyWorship's song/scripture RTF ("\sdeasyworship2").
//
// Each paragraph is a line. EasyWorship-specific control words:
//   \sdslidemarker        an (empty) paragraph that ends a slide
//   \sdparawysiwghidden   a hidden paragraph holding the section label ("Verse 1", "Chorus")

export interface EwSlide {
  label?: string
  lines: string[]
}

interface Para {
  text: string
  hidden: boolean
  marker: boolean
}

// Windows-1252 characters for \'80–\'9f (the rest of \'xx is Latin-1).
const CP1252: Record<number, string> = {
  0x80: '€', 0x82: '‚', 0x83: 'ƒ', 0x84: '„', 0x85: '…', 0x86: '†', 0x87: '‡', 0x88: 'ˆ', 0x89: '‰', 0x8a: 'Š', 0x8b: '‹', 0x8c: 'Œ',
  0x8e: 'Ž', 0x91: '‘', 0x92: '’', 0x93: '“', 0x94: '”', 0x95: '•', 0x96: '–', 0x97: '—', 0x98: '˜', 0x99: '™', 0x9a: 'š', 0x9b: '›',
  0x9c: 'œ', 0x9e: 'ž', 0x9f: 'Ÿ'
}

const SKIP_DESTINATIONS = new Set(['fonttbl', 'colortbl', 'stylesheet', 'info', 'pict', 'header', 'footer'])

function paragraphs(rtf: string): Para[] {
  const out: Para[] = []
  let text = ''
  let hidden = false
  let marker = false
  const stack: boolean[] = []
  let skip = false
  let ucSkip = 0 // fallback characters still to skip after a \uN

  const endPara = (): void => {
    out.push({ text: text.replace(/[ \t]+/g, ' ').trim(), hidden, marker })
    text = ''
  }
  const emit = (s: string): void => {
    if (ucSkip > 0) {
      ucSkip--
      return
    }
    if (!skip) text += s
  }

  for (let i = 0; i < rtf.length; i++) {
    const c = rtf[i]
    if (c === '{') {
      stack.push(skip)
      if (rtf.startsWith('\\*', i + 1)) skip = true
      continue
    }
    if (c === '}') {
      skip = stack.pop() ?? false
      continue
    }
    if (c === '\r' || c === '\n') continue
    if (c !== '\\') {
      emit(c)
      continue
    }

    const next = rtf[i + 1]
    if (next === undefined) break
    if (/[a-z]/i.test(next)) {
      const m = /^([a-z]+)(-?\d+)? ?/i.exec(rtf.slice(i + 1, i + 40))!
      const word = m[1]
      const param = m[2] !== undefined ? Number(m[2]) : undefined
      i += m[0].length
      switch (word) {
        case 'par':
          if (!skip) endPara()
          break
        case 'line':
          emit('\n')
          break
        case 'tab':
          emit(' ')
          break
        case 'pard':
          hidden = false
          marker = false
          break
        case 'sdparawysiwghidden':
          hidden = true
          break
        case 'sdslidemarker':
          marker = true
          break
        case 'u': {
          const code = (param ?? 0) < 0 ? (param ?? 0) + 65536 : (param ?? 0)
          if (!skip) text += String.fromCharCode(code)
          ucSkip = 1 // skip the plain-text fallback that follows (usually "?")
          break
        }
        default:
          if (SKIP_DESTINATIONS.has(word)) skip = true
      }
      continue
    }

    // Control symbols
    i++
    if (next === "'") {
      const byte = parseInt(rtf.slice(i + 1, i + 3), 16)
      i += 2
      emit(byte >= 0x80 && byte <= 0x9f ? (CP1252[byte] ?? '') : String.fromCharCode(byte))
    } else if (next === '\\' || next === '{' || next === '}') emit(next)
    else if (next === '~') emit(' ')
    else if (next === '-' || next === '_') emit(next === '_' ? '-' : '')
  }
  if (text.trim()) endPara()
  return out
}

/** Split EasyWorship RTF into slides, each with its lines and (if present) its section label. */
export function ewSlides(rtf: string): EwSlide[] {
  const slides: EwSlide[] = []
  let cur: EwSlide = { lines: [] }
  const push = (): void => {
    if (cur.lines.length > 0) slides.push(cur)
    cur = { lines: [] }
  }
  for (const p of paragraphs(rtf)) {
    if (p.marker) {
      push()
      continue
    }
    if (p.hidden) {
      if (p.text) cur.label = p.text
      continue
    }
    if (p.text) cur.lines.push(...p.text.split('\n').map((l) => l.trim()).filter(Boolean))
  }
  push()
  return slides
}

/** Slides → this app's song text: "[Section]" headings, blank line between slides. */
export function slidesToSongText(slides: EwSlide[]): string {
  const parts: string[] = []
  let section: string | undefined
  for (const s of slides) {
    if (s.label && s.label !== section) {
      parts.push(`[${s.label}]\n${s.lines.join('\n')}`)
      section = s.label
    } else {
      parts.push(s.lines.join('\n'))
    }
  }
  return parts.join('\n\n')
}
