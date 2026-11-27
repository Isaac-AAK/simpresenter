import { useEffect, useRef, useState } from 'react'
import { BOOK_NAMES, parseReference } from '../../../shared/bibleRef'
import type { BibleTranslation, PassageResult, SearchResult, Verse } from '../../../shared/types'
import { dispatch, useShow } from '../common/show'
import { LowerThirdToggle } from './LowerThirdPanel'
import { useTypeToSearch } from './useTypeToSearch'

/*
 * Works like EasyWorship's Scriptures tab:
 *  - type a reference ("jn 3 16") and the whole chapter opens with those verses selected, as you type;
 *  - click a verse to select it, Shift+click (or Shift+↑/↓) for a range, double-click to put it live;
 *  - Enter puts the selection live; "Next verse" / "Previous verse" step through the chapter while live;
 *  - going live reuses one scripture item, so the service list doesn't fill up with readings.
 */

const SUPERSCRIPT = '⁰¹²³⁴⁵⁶⁷⁸⁹'
const sup = (n: number): string => String(n).replace(/\d/g, (d) => SUPERSCRIPT[Number(d)])

const remember = (key: string, value?: string): string | null => {
  try {
    if (value !== undefined) localStorage.setItem(key, value)
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

type PerSlide = 'auto' | '1' | '2' | '3'

/** Group verses into slides: a fixed number each, or "auto" packs short verses together up to ~260 characters. */
function buildSlides(verses: Verse[], perSlide: PerSlide, numbers: boolean): string[] {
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

/** Selected verse numbers inside the open chapter. */
interface Sel {
  from: number
  to: number
}

/** What the panel shows: one whole chapter, the selection in it, or a passage that runs across chapters. */
interface View {
  chapter: PassageResult
  sel: Sel | null
  /** Set for references like "John 3:16-4:2", which can't be one selection in one chapter. */
  cross: PassageResult | null
}

const bookOf = (c: PassageResult): number => c.verses[0]?.book ?? 1
const chapterOf = (c: PassageResult): number => c.verses[0]?.chapter ?? 1
const lastVerse = (c: PassageResult): number => c.verses[c.verses.length - 1]?.verse ?? 1
/** The chapter's book name in its own translation ("John", "Yohane"). */
const bookLabel = (c: PassageResult): string => c.reference.replace(/\s+\d+$/, '')

function referenceOf(v: View): string {
  if (v.cross) return v.cross.reference
  if (!v.sel) return v.chapter.reference
  const { from, to } = v.sel
  return `${bookLabel(v.chapter)} ${chapterOf(v.chapter)}:${from}${to !== from ? `-${to}` : ''}`
}

function versesOf(v: View): Verse[] {
  if (v.cross) return v.cross.verses
  if (!v.sel) return []
  const { from, to } = v.sel
  return v.chapter.verses.filter((x) => x.verse >= from && x.verse <= to)
}

/** English reference to put back in the search box (the parser knows English names and abbreviations). */
function queryOf(v: View): string {
  const head = `${BOOK_NAMES[bookOf(v.chapter) - 1]} ${chapterOf(v.chapter)}`
  if (!v.sel) return head
  return `${head}:${v.sel.from}${v.sel.to !== v.sel.from ? `-${v.sel.to}` : ''}`
}

export function BiblePanel(): React.JSX.Element {
  const show = useShow()
  const [translations, setTranslations] = useState<BibleTranslation[]>([])
  const [tr, setTr] = useState(() => remember('bible-tr') ?? 'KJV')
  // Reopens where the operator left off when they come back to the tab.
  const [query, setQuery] = useState(() => remember('bible-q') ?? '')
  const [view, setView] = useState<View | null>(null)
  const [results, setResults] = useState<SearchResult[] | null>(null)
  const [error, setError] = useState('')
  const [perSlide, setPerSlide] = useState<PerSlide>(() => (remember('bible-per') as PerSlide) ?? 'auto')
  const [numbers, setNumbers] = useState(() => remember('bible-num') !== '0')

  const chapters = useRef(new Map<string, PassageResult>())
  const request = useRef(0)
  const skipResolve = useRef(false)
  const anchor = useRef<number | null>(null)
  const listRef = useRef<HTMLDivElement>(null)

  const boxRef = useRef<HTMLInputElement>(null)
  useTypeToSearch(boxRef, setQuery)

  const loadTranslations = (): void => void window.stage.bibleTranslations().then(setTranslations)
  useEffect(loadTranslations, [])

  const loadChapter = async (book: number, chapter: number, t = tr): Promise<PassageResult | null> => {
    const key = `${t}|${book}|${chapter}`
    const cached = chapters.current.get(key)
    if (cached) return cached
    const r = await window.stage.bibleLookup(`${BOOK_NAMES[book - 1]} ${chapter}`, t)
    if (typeof r === 'string' || r.verses.length === 0) return null
    chapters.current.set(key, r)
    return r
  }

  /** Show a view and put its reference in the box (without re-reading the box). */
  const showView = (v: View, scrollTo?: number): void => {
    setView(v)
    setResults(null)
    setError('')
    skipResolve.current = true
    setQuery(queryOf(v))
    if (scrollTo !== undefined) requestAnimationFrame(() => listRef.current?.querySelector(`[data-verse="${scrollTo}"]`)?.scrollIntoView({ block: 'center' }))
  }

  /** Read a typed reference: open its chapter and select its verses. */
  const resolve = async (text: string): Promise<View | null> => {
    const ref = parseReference(text)
    if (!ref) return null
    const id = ++request.current
    const chapter = await loadChapter(ref.book, ref.chapter)
    if (id !== request.current) return null // the operator kept typing
    if (!chapter) {
      setError(`${BOOK_NAMES[ref.book - 1]} ${ref.chapter} isn't in ${tr}.`)
      return null
    }
    let v: View
    if (ref.chapterEnd !== undefined && ref.chapterEnd !== ref.chapter) {
      const cross = await window.stage.bibleLookup(text, tr)
      if (id !== request.current) return null
      if (typeof cross === 'string') {
        setError(cross)
        return null
      }
      v = { chapter, sel: null, cross }
    } else {
      const last = lastVerse(chapter)
      const from = Math.min(ref.verseStart ?? 1, last)
      const to = ref.verseStart === undefined ? last : Math.min(Math.max(ref.verseEnd ?? from, from), last)
      v = { chapter, sel: { from, to }, cross: null }
    }
    anchor.current = v.sel?.from ?? null
    setView(v)
    setResults(null)
    setError('')
    requestAnimationFrame(() =>
      listRef.current?.querySelector(`[data-verse="${v.sel?.from ?? 1}"]`)?.scrollIntoView({ block: 'center' })
    )
    return v
  }

  // Follow the box as the operator types (like EasyWorship), a moment after the last key.
  useEffect(() => {
    if (parseReference(query)) remember('bible-q', query)
    if (skipResolve.current) {
      skipResolve.current = false
      return
    }
    const t = setTimeout(() => void resolve(query), 150)
    return () => clearTimeout(t)
  }, [query]) // eslint-disable-line react-hooks/exhaustive-deps

  // Same chapter and selection in the newly chosen translation.
  useEffect(() => {
    remember('bible-tr', tr)
    if (!view) return
    void loadChapter(bookOf(view.chapter), chapterOf(view.chapter), tr).then(async (chapter) => {
      if (!chapter) {
        setError(`${view.chapter.reference} isn't in ${tr}.`)
        return
      }
      const cross = view.cross ? await window.stage.bibleLookup(queryOf({ ...view, cross: null }), tr) : null
      setView({ chapter, sel: view.sel, cross: cross && typeof cross !== 'string' ? cross : null })
    })
  }, [tr]) // eslint-disable-line react-hooks/exhaustive-deps

  const bibleItem = show?.items.find((i) => i.bibleLive)
  const bibleIsLive = !!bibleItem && show?.live.itemId === bibleItem.id && !show.textCleared
  /** The live scripture's label, e.g. "John 3:16 (KJV)", to mark those verses here. */
  const liveRef = bibleIsLive ? bibleItem.title : null
  const label = (v: View): string => `${referenceOf(v)} (${tr})`

  const goLive = (v: View | null = view, slideIndex = 0): void => {
    if (!v) return
    const verses = versesOf(v)
    if (verses.length === 0) return
    const slides = buildSlides(verses, perSlide, numbers)
    dispatch({ type: 'showScripture', item: { title: label(v), text: slides.join('\n\n'), footer: label(v) }, slideIndex })
  }

  const addToService = (): void => {
    if (!view || versesOf(view).length === 0) return
    const slides = buildSlides(versesOf(view), perSlide, numbers)
    dispatch({ type: 'addItem', item: { title: label(view), text: slides.join('\n\n'), kind: 'scripture', footer: label(view) }, afterLive: true })
  }

  /** Move the selection on by its own size (into the next/previous chapter at the ends) and put it live. */
  const step = async (dir: 1 | -1): Promise<void> => {
    if (!view?.sel) return
    const size = view.sel.to - view.sel.from + 1
    let chapter = view.chapter
    let from = dir === 1 ? view.sel.to + 1 : view.sel.from - size
    if (dir === 1 && from > lastVerse(chapter)) {
      const book = bookOf(chapter)
      const next = (await loadChapter(book, chapterOf(chapter) + 1)) ?? (book < 66 ? await loadChapter(book + 1, 1) : null)
      if (!next) return
      chapter = next
      from = 1
    } else if (dir === -1 && view.sel.from === 1) {
      const book = bookOf(chapter)
      const prev = chapterOf(chapter) > 1 ? await loadChapter(book, chapterOf(chapter) - 1) : null
      if (!prev) return
      chapter = prev
      from = Math.max(1, lastVerse(prev) - size + 1)
    }
    from = Math.max(1, from)
    const v: View = { chapter, sel: { from, to: Math.min(from + size - 1, lastVerse(chapter)) }, cross: null }
    anchor.current = from
    showView(v, from)
    goLive(v)
  }

  /** Open the chapter before/after without putting anything live. */
  const turnChapter = async (dir: 1 | -1): Promise<void> => {
    if (!view) return
    const book = bookOf(view.chapter)
    const ch = chapterOf(view.chapter) + dir
    const chapter = ch >= 1 ? await loadChapter(book, ch) : null
    const target =
      chapter ??
      (dir === 1 && book < 66 ? await loadChapter(book + 1, 1) : null) ??
      (dir === -1 && ch < 1 && book > 1 ? await findLastChapter(book - 1) : null)
    if (!target) return
    anchor.current = 1
    showView({ chapter: target, sel: { from: 1, to: 1 }, cross: null }, 1)
    listRef.current?.scrollTo({ top: 0 })
  }

  const findLastChapter = async (book: number): Promise<PassageResult | null> => {
    // Chapters per book aren't listed anywhere handy; walk down from a safe maximum (Psalms has 150).
    for (let ch = 150; ch >= 1; ch--) {
      const c = await loadChapter(book, ch)
      if (c) return c
    }
    return null
  }

  const selectVerse = (verse: number, extend: boolean): View | null => {
    if (!view) return null
    let sel: Sel = { from: verse, to: verse }
    if (extend && anchor.current !== null) sel = { from: Math.min(anchor.current, verse), to: Math.max(anchor.current, verse) }
    else anchor.current = verse
    const v: View = { chapter: view.chapter, sel, cross: null }
    showView(v)
    return v
  }

  const onListKey = (e: React.KeyboardEvent): void => {
    if (!view) return
    const last = lastVerse(view.chapter)
    const cur = view.sel ?? { from: 1, to: 1 }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      e.stopPropagation() // arrows here move the selection, not the live slide
      const edge = e.shiftKey ? (cur.from < (anchor.current ?? cur.from) ? cur.from : cur.to) : e.key === 'ArrowDown' ? cur.to : cur.from
      const verse = Math.min(last, Math.max(1, edge + (e.key === 'ArrowDown' ? 1 : -1)))
      selectVerse(verse, e.shiftKey)
      listRef.current?.querySelector(`[data-verse="${verse}"]`)?.scrollIntoView({ block: 'nearest' })
    } else if (e.key === 'Enter') {
      e.preventDefault()
      e.stopPropagation()
      goLive()
    }
  }

  const onBoxKey = async (e: React.KeyboardEvent): Promise<void> => {
    if (e.key === 'ArrowDown' && view) {
      e.preventDefault()
      listRef.current?.focus()
      return
    }
    if (e.key !== 'Enter') return
    const text = query.trim()
    if (!text) return
    if (parseReference(text)) {
      const v = (await resolve(text)) ?? view
      goLive(v)
      // Hand the keyboard to the chapter: ↑/↓ pick verses, Enter goes live, typing starts a new reference.
      listRef.current?.focus()
    } else {
      const found = await window.stage.bibleSearch(text, tr)
      setResults(found)
      setError(found.length === 0 ? `No verses contain “${text}”.` : '')
    }
  }

  const openResult = async (r: SearchResult, live: boolean): Promise<void> => {
    const chapter = await loadChapter(r.verse.book, r.verse.chapter)
    if (!chapter) return
    anchor.current = r.verse.verse
    const v: View = { chapter, sel: { from: r.verse.verse, to: r.verse.verse }, cross: null }
    showView(v, r.verse.verse)
    if (live) goLive(v)
  }

  const slides = view ? buildSlides(versesOf(view), perSlide, numbers) : []
  const previewIsLive = !!view && liveRef === label(view)
  const liveVerses = (verse: number): boolean => {
    if (!view || !liveRef) return false
    const m = /^(.*) (\d+):(\d+)(?:-(\d+))? \((.+)\)$/.exec(liveRef)
    if (!m || m[1] !== bookLabel(view.chapter) || Number(m[2]) !== chapterOf(view.chapter) || m[5] !== tr) return false
    return verse >= Number(m[3]) && verse <= Number(m[4] ?? m[3])
  }

  return (
    <div className="bible-panel">
      <div className="bible-search">
        <select value={tr} onChange={(e) => setTr(e.target.value)} title="Translation">
          {translations.map((t) => (
            <option key={t.id} value={t.id}>
              {t.id} – {t.name}
            </option>
          ))}
        </select>
        <input
          ref={boxRef}
          autoFocus
          className="bible-input"
          value={query}
          placeholder="jn 3 16 · ps 23 · 1 cor 13:4-7 — Enter goes live · or type words and Enter to search"
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => void onBoxKey(e)}
        />
        <button
          title="Add a translation from a Zefania XML or JSON file"
          onClick={() =>
            void window.stage.importBible().then((err) => {
              if (err) setError(err)
              loadTranslations()
            })
          }
        >
          Import…
        </button>
        {show && <LowerThirdToggle state={show} />}
      </div>
      {error && <p className="warn-text">{error}</p>}

      <div className="bible-body">
        {/* Left: the whole chapter (or search results), like EasyWorship's scripture text */}
        <section className="bible-text">
          {results ? (
            <>
              <div className="bible-text-head">
                <b>
                  {results.length >= 200 ? 'First 200 matches' : `${results.length} match${results.length === 1 ? '' : 'es'}`}
                </b>
                <span className="muted">click to open · double-click to go live</span>
                <div className="spacer" />
                <button onClick={() => setResults(null)}>Back to chapter</button>
              </div>
              <div className="search-results">
                {results.map((r) => (
                  <button key={r.reference} className="result" onClick={() => void openResult(r, false)} onDoubleClick={() => void openResult(r, true)}>
                    <b>{r.reference}</b> {r.verse.text}
                  </button>
                ))}
              </div>
            </>
          ) : view ? (
            <>
              <div className="bible-text-head">
                <button title="Previous chapter" onClick={() => void turnChapter(-1)}>
                  ◂
                </button>
                <b className="chapter-title">{view.chapter.reference}</b>
                <button title="Next chapter" onClick={() => void turnChapter(1)}>
                  ▸
                </button>
                <span className="muted">click a verse · Shift+click for more · double-click or Enter to go live</span>
              </div>
              <div className="chapter-verses" ref={listRef} tabIndex={0} onKeyDown={onListKey}>
                {view.chapter.verses.map((v) => {
                  const selected = !view.cross && !!view.sel && v.verse >= view.sel.from && v.verse <= view.sel.to
                  return (
                    <div
                      key={v.verse}
                      data-verse={v.verse}
                      className={`verse-row ${selected ? 'selected' : ''} ${liveVerses(v.verse) ? 'live' : ''}`}
                      onMouseDown={(e) => e.shiftKey && e.preventDefault()} // no text selection on Shift+click
                      onClick={(e) => selectVerse(v.verse, e.shiftKey)}
                      onDoubleClick={() => goLive(selectVerse(v.verse, false))}
                    >
                      <span className="verse-num">{v.verse}</span>
                      <span>{v.text}</span>
                    </div>
                  )
                })}
              </div>
            </>
          ) : (
            <div className="empty-note">
              Type a reference: <code>jn 3 16</code>, <code>1cor13:4-7</code>, <code>ps 23</code>. The chapter opens as you type with those verses
              selected; press <b>Enter</b> to put them live. Anything that isn't a reference searches the text when you press Enter.
            </div>
          )}
        </section>

        {/* Right: what will go live, as slides */}
        <section className="bible-preview">
          <div className="bible-preview-head">
            <h2 className="passage-title">{view ? label(view) : 'Preview'}</h2>
            {previewIsLive && <span className="live-dot">LIVE</span>}
          </div>
          <div className="row bible-options">
            <label className="inline">
              Verses per slide
              <select
                value={perSlide}
                onChange={(e) => {
                  setPerSlide(e.target.value as PerSlide)
                  remember('bible-per', e.target.value)
                }}
              >
                <option value="auto">Auto (fit)</option>
                <option value="1">1</option>
                <option value="2">2</option>
                <option value="3">3</option>
              </select>
            </label>
            <label className="inline">
              <input
                type="checkbox"
                checked={numbers}
                onChange={(e) => {
                  setNumbers(e.target.checked)
                  remember('bible-num', e.target.checked ? '1' : '0')
                }}
              />
              Verse numbers
            </label>
          </div>

          <div className="bible-slides">
            {slides.length === 0 && <div className="muted">Select verses to see the slides.</div>}
            {slides.map((s, i) => {
              const live = previewIsLive && show?.live.slideIndex === i
              return (
                <button key={i} className={`slide-card ${live ? 'live' : ''}`} title="Click to put this slide live" onClick={() => goLive(view, i)}>
                  <div className="slide-thumb bible-thumb">
                    <span>{s}</span>
                  </div>
                  <div className="slide-label">
                    <span>
                      {i + 1} / {slides.length}
                    </span>
                    {live && <span className="live-text">LIVE</span>}
                  </div>
                </button>
              )
            })}
          </div>

          <div className="bible-go">
            <button className="go-live" disabled={slides.length === 0} onClick={() => goLive()}>
              Go live <span className="key">Enter</span>
            </button>
            <button disabled={slides.length === 0} onClick={addToService} title="Add as its own item in the service, for planned readings">
              + Service
            </button>
          </div>
          <div className="bible-go">
            <button disabled={!view?.sel} onClick={() => void step(-1)} title="Put the verse(s) before this selection live">
              ◂ Previous verse
            </button>
            <button disabled={!view?.sel} onClick={() => void step(1)} title="Put the verse(s) after this selection live">
              Next verse ▸
            </button>
          </div>
          {bibleIsLive && (
            <button className="bible-clear" onClick={() => dispatch({ type: 'clearText' })} title="Take the scripture off the screen (F1)">
              Clear text <span className="key">F1</span>
            </button>
          )}
        </section>
      </div>
    </div>
  )
}
