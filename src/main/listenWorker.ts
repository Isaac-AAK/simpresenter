/**
 * Speech helper for "Listen for verses". Runs in its own process (Electron utilityProcess), so the speech model's
 * work never holds up the show, and a fault in it can't take the app down.
 *
 * Uses sherpa-onnx with the Moonshine speech model (English, offline: nothing leaves the computer) and the Silero
 * voice detector. See verseEar.ts for how speech is cut into pieces.
 *
 * From the main process:  start {dir} | audio {pcm: 16 kHz 16-bit mono} | stop
 * To the main process:    ready | heard {text, final} | error {text}
 */
import { join } from 'node:path'
import { VerseEar, type Transcriber, type VoiceDetector } from './verseEar'

type Msg = { type: 'start'; dir: string } | { type: 'audio'; pcm: ArrayBuffer | Uint8Array } | { type: 'stop' }

const parent = process.parentPort
const post = (m: unknown): void => parent.postMessage(m)

let ear: VerseEar | null = null

function start(dir: string): void {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const sherpa = require('sherpa-onnx-node') as {
    OfflineRecognizer: new (config: object) => {
      createStream(): { acceptWaveform(w: { sampleRate: number; samples: Float32Array }): void }
      decode(stream: unknown): void
      getResult(stream: unknown): { text: string }
    }
    Vad: new (config: object, bufferSeconds: number) => VoiceDetector
  }
  const model = join(dir, 'moonshine-base-en')
  const recognizer = new sherpa.OfflineRecognizer({
    featConfig: { sampleRate: 16000, featureDim: 80 },
    modelConfig: {
      moonshine: { encoder: join(model, 'encoder_model.ort'), mergedDecoder: join(model, 'decoder_model_merged.ort') },
      tokens: join(model, 'tokens.txt'),
      numThreads: 2
    }
  })
  const vad = new sherpa.Vad(
    {
      sileroVad: { model: join(dir, 'silero_vad_v5.onnx'), threshold: 0.5, minSilenceDuration: 0.3, minSpeechDuration: 0.25, maxSpeechDuration: 8, windowSize: 512 },
      sampleRate: 16000,
      numThreads: 1
    },
    60
  )
  const transcriber: Transcriber = {
    transcribe(samples) {
      const stream = recognizer.createStream()
      stream.acceptWaveform({ sampleRate: 16000, samples })
      recognizer.decode(stream)
      return { text: recognizer.getResult(stream).text }
    }
  }
  ear = new VerseEar(transcriber, vad, (h) => post({ type: 'heard', text: h.text, final: h.final }))
}

parent.on('message', (e: { data: Msg }) => {
  const m = e.data
  try {
    if (m.type === 'start') {
      start(m.dir)
      post({ type: 'ready' })
    } else if (m.type === 'audio' && ear) {
      let bytes = m.pcm instanceof ArrayBuffer ? new Uint8Array(m.pcm) : m.pcm
      if (bytes.byteOffset % 2) bytes = bytes.slice() // 16-bit samples need an even start
      const pcm = new Int16Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.byteLength / 2))
      const samples = new Float32Array(pcm.length)
      for (let i = 0; i < pcm.length; i++) samples[i] = pcm[i] / 32768
      ear.accept(samples)
    } else if (m.type === 'stop') {
      ear?.end()
      process.exit(0)
    }
  } catch (err) {
    post({ type: 'error', text: err instanceof Error ? err.message : String(err) })
    if (m.type === 'start') process.exit(2)
  }
})
