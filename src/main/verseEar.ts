/*
 * Live speech → text, in short pieces, for finding Bible references as they're said.
 *
 * A voice detector (Silero) marks where someone is speaking. While they speak, what's been said so far in this
 * stretch is transcribed again about every second ("partial"), so a reference shows up a second or two after it's
 * said even when the preacher doesn't pause. When the stretch ends (a pause, or at most `maxSpeech` seconds), it is
 * transcribed once more as a whole ("final"), which is the most reliable reading.
 *
 * Kept free of Electron and of the speech engine itself, so it can be tested with recordings.
 */

export const SAMPLE_RATE = 16000
/** Silero's window: 512 samples (32 ms) at 16 kHz. */
const WINDOW = 512

export interface Transcriber {
  /** Text for a piece of speech (16 kHz mono, -1…1), and how sure the model was of it (0-1), if it says. */
  transcribe(samples: Float32Array): { text: string; confidence?: number }
}

export interface VoiceDetector {
  acceptWaveform(samples: Float32Array): void
  isDetected(): boolean
  isEmpty(): boolean
  /** `false`: a copy of the samples. Electron refuses memory handed over from native code ("External buffers are not allowed"). */
  front(enableExternalBuffer: false): { start: number; samples: Float32Array }
  pop(): void
  flush(): void
}

export interface Heard {
  text: string
  confidence?: number
  /** true: the whole stretch of speech, finished. false: what has been said so far (it may still change). */
  final: boolean
  /** Seconds of sound taken in when this was heard (for tests). */
  at: number
}

export interface EarOptions {
  /** Seconds between partial transcriptions while someone is speaking. */
  partialEvery?: number
  /** Sound kept from just before the voice detector reacts, in seconds, so the first word isn't clipped. */
  preRoll?: number
}

/** Bring quiet (far-away) speech up to a steady level before the model hears it; never more than 30×. */
export function normalise(samples: Float32Array): Float32Array {
  let sum = 0
  let peak = 0
  for (const s of samples) {
    sum += s * s
    peak = Math.max(peak, Math.abs(s))
  }
  const rms = Math.sqrt(sum / Math.max(1, samples.length))
  if (rms < 1e-5 || peak === 0) return samples
  const gain = Math.min(30, 0.1 / rms, 0.95 / peak)
  if (Math.abs(gain - 1) < 0.05) return samples
  const out = new Float32Array(samples.length)
  for (let i = 0; i < samples.length; i++) out[i] = samples[i] * gain
  return out
}

export class VerseEar {
  private pending = new Float32Array(0)
  private speech: Float32Array[] = []
  private speechLength = 0
  private preRoll: Float32Array[] = []
  private sinceTranscribed = 0
  private taken = 0
  private readonly partialEvery: number
  private readonly preRollWindows: number

  constructor(
    private transcriber: Transcriber,
    private vad: VoiceDetector,
    private onHeard: (h: Heard) => void,
    options: EarOptions = {}
  ) {
    this.partialEvery = Math.round((options.partialEvery ?? 1) * SAMPLE_RATE)
    this.preRollWindows = Math.ceil(((options.preRoll ?? 0.3) * SAMPLE_RATE) / WINDOW)
  }

  /** New sound, any length (16 kHz mono, -1…1). */
  accept(samples: Float32Array): void {
    const all = new Float32Array(this.pending.length + samples.length)
    all.set(this.pending)
    all.set(samples, this.pending.length)
    let at = 0
    for (; at + WINDOW <= all.length; at += WINDOW) this.window(all.subarray(at, at + WINDOW))
    this.pending = all.slice(at)
  }

  /** The sound stopped (input closed): finish what was being said. */
  end(): void {
    this.vad.flush()
    this.finals()
  }

  private window(win: Float32Array): void {
    this.taken += WINDOW
    this.vad.acceptWaveform(win)
    if (this.vad.isDetected()) {
      if (this.speechLength === 0) {
        this.speech = [...this.preRoll]
        this.speechLength = this.preRoll.length * WINDOW
        this.sinceTranscribed = 0
      }
      this.speech.push(win.slice())
      this.speechLength += WINDOW
      this.sinceTranscribed += WINDOW
      if (this.sinceTranscribed >= this.partialEvery) {
        this.sinceTranscribed = 0
        this.hear(this.joined(), false)
      }
    } else {
      this.preRoll.push(win.slice())
      if (this.preRoll.length > this.preRollWindows) this.preRoll.shift()
    }
    this.finals()
  }

  /** Finished stretches of speech from the voice detector. */
  private finals(): void {
    while (!this.vad.isEmpty()) {
      const segment = this.vad.front(false).samples
      this.vad.pop()
      // A new stretch may already have begun in our buffer; the detector's own copy of the finished one is exact.
      this.speech = []
      this.speechLength = 0
      this.sinceTranscribed = 0
      this.hear(segment, true)
    }
  }

  private joined(): Float32Array {
    const out = new Float32Array(this.speechLength)
    let o = 0
    for (const s of this.speech) {
      out.set(s, o)
      o += s.length
    }
    return out
  }

  private hear(samples: Float32Array, final: boolean): void {
    if (samples.length < SAMPLE_RATE * 0.3) return
    const { text, confidence } = this.transcriber.transcribe(normalise(samples))
    if (text.trim()) this.onHeard({ text: text.trim(), confidence, final, at: this.taken / SAMPLE_RATE })
  }
}
