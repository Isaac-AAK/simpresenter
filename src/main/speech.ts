import { app, BrowserWindow } from 'electron'
import { spawn, type ChildProcess } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import type { ParsedRef } from '../shared/bibleRef'
import { readSpokenReference, referenceGrammar, type HeardRef } from '../shared/spokenRef'
import type { HeardVerse, ShowState } from '../shared/types'
import { lookup } from './bible'
import { logError } from './log'
import { SPEECH_SCRIPT } from './speechScript'
import type { StateStore } from './state'

/** Recognised clearly: the recogniser's own confidence (0-1) for a result it accepted. */
const SURE = 0.75
/** Lowest confidence worth suggesting (accepted or not). Below this it's mostly sermon words that happen to sound like numbers. */
const SUGGEST = 0.5
/** A "verse 17" on its own is read against the last reference heard, if it was this recent. */
const CONTEXT_MS = 10 * 60_000
/** The same reference heard again this soon isn't listed twice. */
const REPEAT_MS = 45_000
const KEEP = 12
const TEEN_UNIT: Record<string, string> = { thir: 'three', four: 'four', fif: 'five', six: 'six', seven: 'seven', eigh: 'eight', nine: 'nine' }

interface Line {
  type: string
  text?: string
  texts?: string[]
  confidence?: number
  rejected?: boolean
  value?: number
}

/**
 * Listens to the default microphone for Bible references, using the speech recogniser built into Windows
 * (offline, no account). Runs as a PowerShell helper with a grammar made of Bible references, so it only
 * has to tell "John chapter three verse sixteen" apart from everything else, which it does far better than
 * free dictation. Heard references go into `state.heard`; the control window puts them live.
 */
export class SpeechListener {
  private child: ChildProcess | null = null
  private files: { grammar: string; script: string } | null = null
  private last: { ref: ParsedRef; at: number } | null = null
  private failures: number[] = []
  private stopping = false
  /** The input the running helper listens to: '' = the Windows default device, otherwise a device the control window captures. */
  private input: string | null = null

  constructor(private store: StateStore) {}

  sync(state: ShowState): void {
    const { enabled, deviceId } = state.listen
    // A different input: start again on the new one.
    if (enabled && this.child && this.input !== deviceId) this.stop()
    if (enabled && !this.child) this.start(deviceId)
    if (!enabled && this.child) this.stop()
  }

  /** Sound from the chosen input, captured by the control window (16 kHz, 16-bit, mono PCM). */
  feed(pcm: unknown): void {
    const stdin = this.child?.stdin
    if (!this.input || !stdin || stdin.destroyed) return
    // Over IPC it arrives as an ArrayBuffer or a typed array, depending on the Electron version.
    const buf = pcm instanceof ArrayBuffer ? Buffer.from(pcm) : ArrayBuffer.isView(pcm) ? Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength) : null
    if (buf && buf.length <= 64_000) stdin.write(buf)
  }

  private start(deviceId: string): void {
    this.stopping = false
    this.input = deviceId
    if (!this.files) {
      const dir = app.getPath('temp')
      this.files = { grammar: join(dir, 'simpresenter-bible-grammar.xml'), script: join(dir, 'simpresenter-listen.ps1') }
      writeFileSync(this.files.grammar, referenceGrammar(), 'utf8')
      // With a byte-order mark, Windows PowerShell reads the file as UTF-8.
      writeFileSync(this.files.script, '\ufeff' + SPEECH_SCRIPT, 'utf8')
    }
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', this.files.script], {
      env: { ...process.env, SP_GRAMMAR: this.files.grammar, SP_PARENT: String(process.pid), ...(deviceId ? { SP_STDIN: '1' } : {}) },
      windowsHide: true
    })
    this.child = child
    child.stdin?.on('error', () => {}) // writes racing the helper's exit
    this.store.patch({ listenStatus: 'Starting…' })

    let stderr = ''
    let ended = false // the sound input stopped (e.g. the microphone was unplugged)
    child.stderr?.on('data', (d: Buffer) => (stderr = (stderr + d.toString()).slice(-2000)))
    if (child.stdout) createInterface({ input: child.stdout }).on('line', (raw) => {
      let line: Line
      try {
        line = JSON.parse(raw) as Line
      } catch {
        return
      }
      if (this.child !== child) return
      if (line.type === 'ready') this.store.patch({ listenStatus: 'listening' })
      else if (line.type === 'error') this.store.patch({ listenStatus: line.text ?? 'Listening stopped.' })
      else if (line.type === 'level') this.sendLevel(line.value ?? 0)
      else if (line.type === 'heard') this.heard(line.texts ?? [], line.confidence ?? 0, !!line.rejected)
      else if (line.type === 'end') ended = true
    })
    child.on('error', (e) => {
      logError('listen', e)
      if (this.child !== child) return
      // PowerShell couldn't start at all ('exit' may never come): show why and turn Listen off, so the
      // button doesn't stay on with nothing listening.
      this.child = null
      this.input = null
      this.sendLevel(0)
      this.store.patch({ listenStatus: `Couldn't start listening: ${e.message}` })
      this.store.dispatch({ type: 'listenSettings', patch: { enabled: false } })
    })
    child.on('exit', (code) => {
      if (this.child !== child) return
      this.child = null
      this.sendLevel(0)
      if (this.stopping) return
      if (stderr.trim()) logError('listen', stderr.trim())
      const status = this.store.get().listenStatus
      // The script already said why (no recogniser, no microphone): leave that showing, and stop.
      if (status !== 'listening' && status !== 'Starting…') {
        this.store.dispatch({ type: 'listenSettings', patch: { enabled: false } })
        return
      }
      // Stopped unexpectedly: start again, unless it keeps happening.
      const now = Date.now()
      this.failures = [...this.failures.filter((t) => now - t < 60_000), now]
      if (this.failures.length > 3) {
        this.store.patch({
          listenStatus: ended ? 'The microphone stopped sending sound. Check it is plugged in, then press Listen again.' : `Listening stopped (code ${code}). See errors.log.`
        })
        this.store.dispatch({ type: 'listenSettings', patch: { enabled: false } })
        return
      }
      setTimeout(() => this.sync(this.store.get()), 1000)
    })
  }

  stop(): void {
    this.stopping = true
    const child = this.child
    this.child = null
    this.input = null
    child?.kill()
    this.sendLevel(0)
    if (this.store.get().listenStatus) this.store.patch({ listenStatus: '' })
  }

  private sendLevel(level: number): void {
    for (const w of BrowserWindow.getAllWindows()) {
      if (!w.isDestroyed() && /control\.html/.test(w.webContents.getURL())) w.webContents.send('listen:level', level)
    }
  }

  /** Is this a passage that exists? "Twenty twenty-six" can sound like "Nahum 26", but Nahum has 3 chapters. */
  private exists(ref: HeardRef): boolean {
    const found = lookup(ref.label, 'KJV')
    if (typeof found === 'string') return false
    if (ref.verseStart === undefined) return true
    // The verses must all be there: "John 3:16 to 40" (John 3 has 36 verses) is most likely misheard.
    const verses = found.verses.map((v) => v.verse)
    return verses.includes(ref.verseStart) && verses.includes(ref.verseEnd ?? ref.verseStart)
  }

  /** What the recogniser heard: its best guess first, then alternatives. The first real passage wins. */
  private heard(texts: string[], confidence: number, rejected: boolean): void {
    if (confidence < SUGGEST) return
    const now = Date.now()
    const previous = this.last && now - this.last.at < CONTEXT_MS ? this.last.ref : null
    let ref: HeardRef | null = null
    let best = false // found in the recogniser's best guess (not an alternative)
    // Last resort: "-teen" is often added to a short number ("one nine" heard as "one nineteen").
    const unteen = texts.flatMap((t) => [...t.matchAll(/\b(thir|four|fif|six|seven|eigh|nine)teen\b/g)].map((m) => t.slice(0, m.index) + TEEN_UNIT[m[1]] + t.slice(m.index + m[0].length)))
    for (const [i, text] of [...texts, ...unteen].entries()) {
      const r = readSpokenReference(text, previous)
      if (r && this.exists(r)) {
        ref = r
        best = i === 0
        break
      }
    }
    if (!ref) return
    this.last = { ref, at: now }

    const state = this.store.get()
    const recent = state.heard.find((h) => h.label === ref.label && now - h.at < REPEAT_MS)
    if (recent) return
    const verse: HeardVerse = {
      id: randomUUID(),
      label: ref.label,
      at: now,
      confidence,
      sure: !rejected && best && confidence >= SURE && ref.verseStart !== undefined
    }
    this.store.patch({ heard: [verse, ...state.heard].slice(0, KEEP) })
  }
}
