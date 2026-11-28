import { useEffect, useState } from 'react'
import type { ShowState } from '../../../shared/types'

/*
 * The sound input for listening to the preacher: captured here (in the control window, which is always open),
 * turned into 16 kHz 16-bit mono sound and streamed through the main process to the speech helper.
 */

export interface InputDevice {
  deviceId: string
  label: string
}

/** Level (0-100) and problems of the captured input, for the listen bar. */
type CaptureEvent = { level: number } | { error: string }
const captureListeners = new Set<(e: CaptureEvent) => void>()
/** The latest problem (or '' once fixed), replayed to the listen bar when it opens later (e.g. on switching to the Bible tab). */
let lastError = ''
const emit = (e: CaptureEvent): void => {
  if ('error' in e) lastError = e.error
  captureListeners.forEach((l) => l(e))
}
export function onCapture(cb: (e: CaptureEvent) => void): () => void {
  captureListeners.add(cb)
  if (lastError) cb({ error: lastError })
  return () => void captureListeners.delete(cb)
}

/** Sound inputs (microphones, line-in, the mixer's USB interface…). Asks for permission once so their names show. */
export async function listInputs(): Promise<InputDevice[]> {
  let devices = await navigator.mediaDevices.enumerateDevices()
  if (devices.some((d) => d.kind === 'audioinput' && !d.label)) {
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: true })
      s.getTracks().forEach((t) => t.stop())
      devices = await navigator.mediaDevices.enumerateDevices()
    } catch {
      // no permission or no input: fall through with what we have
    }
  }
  return (
    devices
      // "default" and "communications" are Windows' own picks, already covered by the "Windows default" choice.
      .filter((d) => d.kind === 'audioinput' && d.deviceId !== 'default' && d.deviceId !== 'communications')
      .map((d, i) => ({ deviceId: d.deviceId, label: d.label || `Input ${i + 1}` }))
  )
}

/** The inputs, kept up to date as devices are plugged in and out. */
export function useInputs(): InputDevice[] {
  const [inputs, setInputs] = useState<InputDevice[]>([])
  useEffect(() => {
    const refresh = (): void => void listInputs().then(setInputs)
    refresh()
    navigator.mediaDevices.addEventListener('devicechange', refresh)
    return () => navigator.mediaDevices.removeEventListener('devicechange', refresh)
  }, [])
  return inputs
}

/** While listening, capture the chosen input (or the Windows default) and stream it to the speech helper. Lives in the control window's root. */
export function useListenCapture(state: ShowState | null): void {
  const enabled = !!state?.listen?.enabled
  const deviceId = state?.listen?.deviceId ?? ''
  useEffect(() => {
    if (!enabled) return
    let stopped = false
    let stream: MediaStream | null = null
    let ctx: AudioContext | null = null
    void (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          // The plain voice: no processing meant for video calls (the speech helper evens out the level itself).
          audio: { ...(deviceId ? { deviceId: { exact: deviceId } } : {}), echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 }
        })
      } catch (e) {
        emit({ error: `Can't open the ${deviceId ? 'chosen' : 'Windows default'} input (${e instanceof Error ? e.name : 'error'}). Is it plugged in?` })
        return
      }
      if (stopped) {
        stream.getTracks().forEach((t) => t.stop())
        return
      }
      stream.getAudioTracks()[0]?.addEventListener('ended', () => emit({ error: 'The chosen input stopped (unplugged?).' }))
      emit({ error: '' })
      // The browser resamples to 16 kHz for us.
      ctx = new AudioContext({ sampleRate: 16000 })
      const source = ctx.createMediaStreamSource(stream)
      // ScriptProcessor rather than an AudioWorklet: the page's security policy doesn't allow loading worklet code.
      const node = ctx.createScriptProcessor(2048, 1, 1)
      node.onaudioprocess = (e) => {
        const f = e.inputBuffer.getChannelData(0)
        const pcm = new Int16Array(f.length)
        let sum = 0
        for (let i = 0; i < f.length; i++) {
          const v = Math.max(-1, Math.min(1, f[i]))
          pcm[i] = v * 32767
          sum += v * v
        }
        window.stage.sendListenAudio(pcm.buffer)
        emit({ level: Math.min(100, Math.sqrt(sum / f.length) * 300) })
      }
      source.connect(node)
      node.connect(ctx.destination) // a ScriptProcessor only runs when connected; it outputs silence
    })()
    return () => {
      stopped = true
      stream?.getTracks().forEach((t) => t.stop())
      void ctx?.close()
      emit({ level: 0 })
      emit({ error: '' }) // a problem with this input no longer applies
    }
  }, [enabled, deviceId])
}
