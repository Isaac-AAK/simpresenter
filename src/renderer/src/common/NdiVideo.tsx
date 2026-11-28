import { useEffect, useRef, useState } from 'react'

export interface NdiFrame {
  /** The NDI source the frame came from (the audience and the LED wall can show different ones). */
  source: string
  width: number
  height: number
  fourcc: number
  stride: number
  data: Uint8Array
}

/** Sound from an NDI source: float32 samples, one plane per channel (`stride` bytes apart). */
export interface NdiAudioFrame {
  kind: 'audio'
  source: string
  sampleRate: number
  channels: number
  samples: number
  stride: number
  data: Uint8Array
}

type Listener = (f: NdiFrame) => void
const listeners = new Set<Listener>()
type AudioListener = (f: NdiAudioFrame) => void
export const audioListeners = new Set<AudioListener>()

// The preload hands over a MessagePort (once per page load, again if the NDI helper restarts).
window.addEventListener('message', (e: MessageEvent) => {
  if ((e.data as { type?: string })?.type !== 'stage-ndi-port' || !e.ports[0]) return
  const port = e.ports[0]
  port.onmessage = (m: MessageEvent<NdiFrame | NdiAudioFrame>) => {
    const f = m.data
    if ('kind' in f && f.kind === 'audio') for (const l of audioListeners) l(f)
    else for (const l of listeners) l(f as NdiFrame)
  }
})

const FOURCC_UYVY = 0x59565955
const FOURCC_RGBA = 0x41424752
const FOURCC_RGBX = 0x58424752

const VERTEX = `#version 300 es
in vec2 pos;
void main() { gl_Position = vec4(pos, 0.0, 1.0); }`

// UYVY: each RGBA texel holds two pixels (U, Y0, V, Y1). BT.709, video range.
// BGRA: swap red and blue.
const FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D tex;
uniform int mode; // 0 = UYVY, 1 = BGRA, 2 = RGBA
uniform float height;
out vec4 color;
void main() {
  ivec2 p = ivec2(int(gl_FragCoord.x), int(height - gl_FragCoord.y));
  if (mode == 0) {
    vec4 t = texelFetch(tex, ivec2(p.x / 2, p.y), 0);
    float y = (p.x % 2 == 0) ? t.g : t.a;
    y = (y - 16.0 / 255.0) * (255.0 / 219.0);
    float u = (t.r - 128.0 / 255.0) * (255.0 / 224.0);
    float v = (t.b - 128.0 / 255.0) * (255.0 / 224.0);
    color = vec4(y + 1.5748 * v, y - 0.1873 * u - 0.4681 * v, y + 1.8556 * u, 1.0);
  } else if (mode == 1) {
    color = texelFetch(tex, p, 0).bgra;
  } else {
    color = texelFetch(tex, p, 0);
  }
}`

function setup(gl: WebGL2RenderingContext): { mode: WebGLUniformLocation; height: WebGLUniformLocation } {
  const shader = (type: number, src: string): WebGLShader => {
    const s = gl.createShader(type)!
    gl.shaderSource(s, src)
    gl.compileShader(s)
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader error')
    return s
  }
  const prog = gl.createProgram()!
  gl.attachShader(prog, shader(gl.VERTEX_SHADER, VERTEX))
  gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FRAGMENT))
  gl.linkProgram(prog)
  gl.useProgram(prog)
  const buf = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, buf)
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
  const loc = gl.getAttribLocation(prog, 'pos')
  gl.enableVertexAttribArray(loc)
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0)
  const tex = gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D, tex)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  return { mode: gl.getUniformLocation(prog, 'mode')!, height: gl.getUniformLocation(prog, 'height')! }
}

/** Live picture from an NDI source, drawn with WebGL straight from the frames the NDI helper sends. */
export function NdiVideo({ source, fit = 'cover' }: { source: string; fit?: 'cover' | 'contain' | 'fill' }): React.JSX.Element {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [waiting, setWaiting] = useState(true)

  useEffect(() => {
    const el = canvas.current!
    const gl = el.getContext('webgl2', { alpha: false, antialias: false, preserveDrawingBuffer: false })
    if (!gl) return
    const u = setup(gl)
    let pending: NdiFrame | null = null
    let raf = 0

    const draw = (): void => {
      raf = 0
      const f = pending
      pending = null
      if (!f) return
      if (el.width !== f.width || el.height !== f.height) {
        el.width = f.width
        el.height = f.height
      }
      gl.viewport(0, 0, f.width, f.height)
      const uyvy = f.fourcc === FOURCC_UYVY
      gl.pixelStorei(gl.UNPACK_ROW_LENGTH, f.stride / 4)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, uyvy ? f.width / 2 : f.width, f.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, f.data)
      gl.uniform1i(u.mode, uyvy ? 0 : f.fourcc === FOURCC_RGBA || f.fourcc === FOURCC_RGBX ? 2 : 1)
      gl.uniform1f(u.height, f.height)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    }

    const onFrame = (f: NdiFrame): void => {
      if (f.source !== source) return
      pending = f // only the newest frame matters
      setWaiting(false)
      if (!raf) raf = requestAnimationFrame(draw)
    }
    listeners.add(onFrame)
    return () => {
      listeners.delete(onFrame)
      if (raf) cancelAnimationFrame(raf)
    }
  }, [source])

  // A new source starts with "Connecting…" until its first frame.
  useEffect(() => setWaiting(true), [source])

  return (
    <>
      <canvas ref={canvas} className="fill" style={{ width: '100%', height: '100%', objectFit: fit }} />
      {waiting && <div className="fill source-error">Connecting to NDI source “{source}”…</div>}
    </>
  )
}

/** Seconds of sound kept queued, to ride out uneven delivery over the network. */
const AUDIO_LEAD = 0.12

/**
 * Plays an NDI source's sound. Frames (about 20 ms each) are queued back to back on the Web Audio clock;
 * after a gap, or if the queue drifts too far ahead, it starts again a short moment ahead of now.
 */
export function NdiAudio({ source, volume }: { source: string; volume: number }): null {
  const gainRef = useRef<GainNode | null>(null)
  const volumeRef = useRef(volume)
  volumeRef.current = volume

  useEffect(() => {
    const ctx = new AudioContext({ latencyHint: 'interactive' })
    const gain = ctx.createGain()
    gain.gain.value = volumeRef.current
    gain.connect(ctx.destination)
    gainRef.current = gain
    let next = 0
    // Frames queued but not finished yet: stopped when the queue restarts, so old sound never overlaps new.
    const queued = new Set<AudioBufferSourceNode>()

    const onAudio = (f: NdiAudioFrame): void => {
      if (f.source !== source || f.samples <= 0 || f.channels <= 0) return
      // The bytes arrive in their own buffer; copy if they don't start on a 4-byte boundary.
      const bytes = f.data.byteOffset % 4 === 0 ? f.data : f.data.slice()
      const all = new Float32Array(bytes.buffer as ArrayBuffer, bytes.byteOffset, Math.floor(bytes.byteLength / 4))
      const perChannel = f.stride / 4
      const channels = Math.min(f.channels, 8)
      const buf = ctx.createBuffer(channels, f.samples, f.sampleRate)
      for (let c = 0; c < channels; c++) buf.copyToChannel(all.subarray(c * perChannel, c * perChannel + f.samples), c)
      const now = ctx.currentTime
      if (next < now + 0.01 || next > now + 0.5) {
        // Restart the queue a short moment ahead of now; drop whatever was still waiting to play.
        for (const old of queued) {
          old.onended = null
          old.stop()
          old.disconnect()
        }
        queued.clear()
        next = now + AUDIO_LEAD
      }
      const node = ctx.createBufferSource()
      node.buffer = buf
      node.connect(gain)
      node.onended = () => {
        queued.delete(node)
        node.disconnect()
      }
      queued.add(node)
      node.start(next)
      next += buf.duration
    }
    audioListeners.add(onAudio)
    return () => {
      audioListeners.delete(onAudio)
      gainRef.current = null
      void ctx.close()
    }
  }, [source])

  useEffect(() => {
    if (gainRef.current) gainRef.current.gain.value = volume
  }, [volume])
  return null
}
