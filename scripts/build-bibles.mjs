// Converts scrollmapper/bible_databases JSON files into the app's compact format:
//   { id, name, books: string[66][chapter][verse] }
// Usage: node scripts/build-bibles.mjs <source.json> <ID> "<Name>" <out.json>
import { readFileSync, writeFileSync } from 'node:fs'

const [src, id, name, out] = process.argv.slice(2)
if (!src || !id || !name || !out) {
  console.error('usage: build-bibles.mjs <source.json> <ID> "<Name>" <out.json>')
  process.exit(1)
}

// KJV marks translator-supplied words with [brackets]; show them as plain text.
const clean = (t) => t.replace(/\[([^\]]*)\]/g, '$1').replace(/\s+/g, ' ').trim()

const data = JSON.parse(readFileSync(src, 'utf8'))
const books = data.books.slice(0, 66).map((b) =>
  b.chapters.map((c) => {
    const verses = []
    for (const v of c.verses) verses[v.verse - 1] = clean(v.text)
    return Array.from(verses, (v) => v ?? '')
  })
)
if (books.length !== 66) throw new Error(`expected 66 books, got ${books.length}`)
writeFileSync(out, JSON.stringify({ id, name, books }))
const verseCount = books.flat(2).length
console.log(`${id}: ${verseCount} verses -> ${out}`)
