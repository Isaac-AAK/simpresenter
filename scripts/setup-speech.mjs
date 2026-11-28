// Downloads the speech model for "Listen for verses" into resources/speech (too big for git; the build bundles it).
//   npm run setup:speech
// Files come from the sherpa-onnx project's releases and are checked against known SHA-256 hashes.
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const RELEASE = 'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models'
const MODEL = 'sherpa-onnx-moonshine-base-en-quantized-2026-02-27'
const FILES = {
  [`${MODEL}.tar.bz2`]: '43232c1d13013d37317163baec3135bd771a186a4356f28c889bab453bb0e891',
  'silero_vad_v5.onnx': '6b99cbfd39246b6706f98ec13c7c50c6b299181f2474fa05cbc8046acc274396'
}
const out = join(import.meta.dirname, '..', 'resources', 'speech')
const modelDir = join(out, 'moonshine-base-en')
const needed = ['encoder_model.ort', 'decoder_model_merged.ort', 'tokens.txt', 'LICENSE']

if (needed.every((f) => existsSync(join(modelDir, f))) && existsSync(join(out, 'silero_vad_v5.onnx'))) {
  console.log('Speech model already in resources/speech.')
  process.exit(0)
}

const work = mkdtempSync(join(tmpdir(), 'simpresenter-speech-'))
try {
  for (const [name, sha] of Object.entries(FILES)) {
    console.log(`Downloading ${name}…`)
    const res = await fetch(`${RELEASE}/${name}`)
    if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`)
    const data = Buffer.from(await res.arrayBuffer())
    const got = createHash('sha256').update(data).digest('hex')
    if (got !== sha) throw new Error(`${name}: unexpected SHA-256 ${got}`)
    writeFileSync(join(work, name), data)
  }
  // Windows 10+ has bsdtar, which reads .tar.bz2.
  execFileSync('tar', ['-xjf', `${MODEL}.tar.bz2`, `${MODEL}/encoder_model.ort`, `${MODEL}/decoder_model_merged.ort`, `${MODEL}/tokens.txt`, `${MODEL}/LICENSE`], { cwd: work })
  mkdirSync(modelDir, { recursive: true })
  for (const f of needed) copyFileSync(join(work, MODEL, f), join(modelDir, f))
  copyFileSync(join(work, 'silero_vad_v5.onnx'), join(out, 'silero_vad_v5.onnx'))
  console.log(`Speech model ready in ${out} (${needed.length + 1} files).`)
} finally {
  rmSync(work, { recursive: true, force: true })
}
