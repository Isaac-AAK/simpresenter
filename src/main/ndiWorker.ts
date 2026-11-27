/**
 * NDI helper. Runs in its own process (Electron utilityProcess) so a fault in the NDI
 * library can't take down the show. Talks to the installed NDI 6 Runtime through koffi.
 *
 * From the main process:  find | receive {source} | addConsumer {every} + port | send {name, width, height, rgba}
 * To the main process:    sources {list} | status {text}
 * To consumers (windows): frame {width, height, fourcc, stride, data}
 */
import koffi from 'koffi'
import { join } from 'node:path'
import type { MessagePortMain } from 'electron'

type Msg =
  | { type: 'find' }
  | { type: 'receive'; source: string | null }
  | { type: 'addConsumer'; every: number }
  | { type: 'send'; name: string; width: number; height: number; data: Uint8Array; alpha?: boolean }
  | { type: 'stopSend'; name: string }

const parent = process.parentPort
const post = (m: unknown): void => parent.postMessage(m)

const dir = process.env.NDI_RUNTIME_DIR_V6 ?? process.env.NDI_RUNTIME_DIR_V5
if (!dir) {
  post({ type: 'status', text: 'NDI runtime not found. Install NDI Tools from ndi.video.' })
  process.exit(0)
}

let lib: ReturnType<typeof koffi.load>
try {
  lib = koffi.load(join(dir, 'Processing.NDI.Lib.x64.dll'))
} catch (e) {
  post({ type: 'status', text: `Couldn't load the NDI runtime: ${String(e)}` })
  process.exit(0)
}

// ---- NDI C API (Processing.NDI.Lib.h)
koffi.struct('NDIlib_source_t', { p_ndi_name: 'const char *', p_url_address: 'const char *' })
koffi.struct('NDIlib_find_create_t', { show_local_sources: 'bool', p_groups: 'const char *', p_extra_ips: 'const char *' })
koffi.struct('NDIlib_recv_create_v3_t', {
  source_to_connect_to: 'NDIlib_source_t',
  color_format: 'int',
  bandwidth: 'int',
  allow_video_fields: 'bool',
  p_ndi_recv_name: 'const char *'
})
koffi.struct('NDIlib_video_frame_v2_t', {
  xres: 'int',
  yres: 'int',
  FourCC: 'uint32_t',
  frame_rate_N: 'int',
  frame_rate_D: 'int',
  picture_aspect_ratio: 'float',
  frame_format_type: 'int',
  timecode: 'int64_t',
  p_data: 'void *',
  line_stride_in_bytes: 'int',
  p_metadata: 'void *',
  timestamp: 'int64_t'
})
koffi.struct('NDIlib_send_create_t', { p_ndi_name: 'const char *', p_groups: 'const char *', clock_video: 'bool', clock_audio: 'bool' })

const ndi = {
  initialize: lib.func('bool NDIlib_initialize()'),
  findCreate: lib.func('void *NDIlib_find_create_v2(const NDIlib_find_create_t *settings)'),
  findSources: lib.func('void *NDIlib_find_get_current_sources(void *finder, _Out_ uint32_t *count)'),
  recvCreate: lib.func('void *NDIlib_recv_create_v3(const NDIlib_recv_create_v3_t *settings)'),
  recvDestroy: lib.func('void NDIlib_recv_destroy(void *recv)'),
  recvCapture: lib.func(
    'int NDIlib_recv_capture_v2(void *recv, _Out_ NDIlib_video_frame_v2_t *video, void *audio, void *meta, uint32_t timeout_ms)'
  ),
  recvFreeVideo: lib.func('void NDIlib_recv_free_video_v2(void *recv, const NDIlib_video_frame_v2_t *video)'),
  sendCreate: lib.func('void *NDIlib_send_create(const NDIlib_send_create_t *settings)'),
  sendVideo: lib.func('void NDIlib_send_send_video_v2(void *sender, const NDIlib_video_frame_v2_t *video)'),
  sendDestroy: lib.func('void NDIlib_send_destroy(void *sender)')
}

const FRAME_VIDEO = 1
const COLOR_UYVY_BGRA = 1 // UYVY when there's no alpha, BGRA when there is: half the bytes of BGRA for camera feeds
const BANDWIDTH_HIGHEST = 100
const FOURCC_BGRA = 0x41524742
const FRAME_PROGRESSIVE = 1

if (!ndi.initialize()) {
  post({ type: 'status', text: 'NDI could not start (unsupported CPU?).' })
  process.exit(0)
}
post({ type: 'status', text: 'ready' })

// ---- finding sources
const finder = ndi.findCreate({ show_local_sources: true, p_groups: null, p_extra_ips: null })
let lastList = ''
function findSources(): void {
  const count = [0]
  const ptr = ndi.findSources(finder, count)
  const list: string[] = count[0] > 0 ? (koffi.decode(ptr, 'NDIlib_source_t', count[0]) as { p_ndi_name: string }[]).map((s) => s.p_ndi_name) : []
  const key = list.join('\n')
  if (key !== lastList) {
    lastList = key
    post({ type: 'sources', list })
  }
}
setInterval(findSources, 2000)

// ---- receiving one source and fanning frames out to windows
interface Consumer {
  port: MessagePortMain
  /** Minimum ms between frames (the control-window preview doesn't need every frame). */
  gapMs: number
  last: number
}
const consumers = new Set<Consumer>()
let receiver: unknown = null
let receiving: string | null = null
let generation = 0

function capture(gen: number): void {
  if (gen !== generation || !receiver) return
  const frame = {} as Record<string, unknown>
  ndi.recvCapture.async(receiver, frame, null, null, 500, (err: unknown, kind: number) => {
    if (gen !== generation) {
      // Receiver was replaced while we waited; it's already destroyed, nothing to free.
      return
    }
    if (!err && kind === FRAME_VIDEO) {
      const height = frame.yres as number
      const stride = frame.line_stride_in_bytes as number
      // Copy out of NDI's buffer, then hand the buffer straight back.
      // (koffi.view can't be used: Electron's V8 memory cage forbids buffers over outside memory.)
      const data = koffi.decode(frame.p_data, 'uint8_t', stride * height) as Uint8Array
      ndi.recvFreeVideo(receiver, frame)
      for (const c of consumers) {
        const now = Date.now()
        if (now - c.last >= c.gapMs) {
          c.last = now
          c.port.postMessage({ width: frame.xres, height, fourcc: frame.FourCC, stride, data })
        }
      }
    }
    setImmediate(() => capture(gen))
  })
}

function receive(source: string | null): void {
  if (source === receiving) return
  generation++
  if (receiver) {
    // Give an in-flight capture time to return before destroying it.
    const old = receiver
    setTimeout(() => ndi.recvDestroy(old), 700)
  }
  receiver = null
  receiving = source
  if (!source) return
  receiver = ndi.recvCreate({
    source_to_connect_to: { p_ndi_name: source, p_url_address: null },
    color_format: COLOR_UYVY_BGRA,
    bandwidth: BANDWIDTH_HIGHEST,
    allow_video_fields: false,
    p_ndi_recv_name: 'SimPresenter'
  })
  if (!receiver) {
    post({ type: 'status', text: `Couldn't connect to "${source}".` })
    receiving = null
    return
  }
  capture(generation)
}

// ---- sending outputs
interface Sender {
  handle: unknown
  buf: bigint
  size: number
  type: ReturnType<typeof koffi.array> | null
  width: number
  height: number
  lastSent: number
}
const senders = new Map<string, Sender>()

/**
 * Chromium renders transparent pixels with premultiplied colour; NDI expects straight colour.
 * Without this, semi-transparent parts (a see-through bar, soft shadows) key dark and muddy.
 */
function unpremultiply(d: Uint8Array): void {
  for (let i = 0; i < d.length; i += 4) {
    const a = d[i + 3]
    if (a === 0 || a === 255) continue
    const k = 255 / a
    d[i] = Math.min(255, Math.round(d[i] * k))
    d[i + 1] = Math.min(255, Math.round(d[i + 1] * k))
    d[i + 2] = Math.min(255, Math.round(d[i + 2] * k))
  }
}

function send(name: string, width: number, height: number, data: Uint8Array, alpha = false): void {
  if (alpha) unpremultiply(data)
  let s = senders.get(name)
  if (!s) {
    const handle = ndi.sendCreate({ p_ndi_name: name, p_groups: null, clock_video: false, clock_audio: false })
    if (!handle) return post({ type: 'status', text: `Couldn't create NDI output "${name}".` })
    s = { handle, buf: 0n, size: 0, type: null, width: 0, height: 0, lastSent: 0 }
    senders.set(name, s)
  }
  if (width * height * 4 !== data.byteLength) return // not a whole BGRA frame
  if (s.size !== data.byteLength) {
    if (s.buf) koffi.free(s.buf)
    s.buf = koffi.alloc('uint8_t', data.byteLength) as bigint
    s.size = data.byteLength
    s.type = koffi.array('uint8_t', s.size)
  }
  koffi.encode(s.buf, s.type!, data)
  s.width = width
  s.height = height
  transmit(s)
}

function transmit(s: Sender): void {
  ndi.sendVideo(s.handle, {
    xres: s.width,
    yres: s.height,
    FourCC: FOURCC_BGRA,
    frame_rate_N: 30000,
    frame_rate_D: 1001,
    picture_aspect_ratio: 0,
    frame_format_type: FRAME_PROGRESSIVE,
    timecode: 9223372036854775807n, // NDIlib_send_timecode_synthesize
    p_data: s.buf,
    line_stride_in_bytes: s.width * 4,
    p_metadata: null,
    timestamp: 0n
  })
  s.lastSent = Date.now()
}

// Windows only repaint when something changes; resend the last frame so receivers don't think we're gone.
setInterval(() => {
  const now = Date.now()
  for (const s of senders.values()) if (s.buf && now - s.lastSent > 900) transmit(s)
}, 500)

function stopSend(name: string): void {
  const s = senders.get(name)
  if (!s) return
  ndi.sendDestroy(s.handle)
  if (s.buf) koffi.free(s.buf)
  senders.delete(name)
}

parent.on('message', (e: Electron.MessageEvent) => {
  const m = e.data as Msg
  switch (m.type) {
    case 'find':
      lastList = ''
      findSources()
      break
    case 'receive':
      receive(m.source)
      break
    case 'addConsumer': {
      const port = e.ports[0]
      if (!port) return
      const c: Consumer = { port, gapMs: m.every > 1 ? 120 : 0, last: 0 }
      consumers.add(c)
      port.on('close', () => consumers.delete(c))
      port.start()
      break
    }
    case 'send':
      send(m.name, m.width, m.height, m.data, m.alpha)
      break
    case 'stopSend':
      stopSend(m.name)
      break
  }
})
