import { useEffect, useRef, type CSSProperties } from 'react'
import { playbackPosition, type Playback } from '../../../shared/types'

interface Props {
  src: string
  playback: Playback
  loop: boolean
  muted: boolean
  volume: number
  fit: CSSProperties['objectFit']
  /** Called with the video's length once known. */
  onDuration?: (seconds: number) => void
}

/**
 * A video that follows a shared playback anchor: it plays itself, and every half second
 * checks it's within 0.3 s of where the clock says it should be, seeking if not.
 * Every window showing the same video does this, so they all stay in step.
 */
export function SyncedVideo({ src, playback, loop, muted, volume, fit, onDuration }: Props): React.JSX.Element {
  const ref = useRef<HTMLVideoElement>(null)
  const latest = useRef({ playback, loop })
  latest.current = { playback, loop }

  const sync = useRef(() => {
    const v = ref.current
    if (!v) return
    const { playback: p, loop: looping } = latest.current
    const dur = v.duration
    if (!Number.isFinite(dur) || dur <= 0) return // metadata not loaded yet

    let target = playbackPosition(p, Date.now()) / 1000
    let ended = false
    if (looping) target = ((target % dur) + dur) % dur
    else if (target >= dur) {
      target = dur
      ended = true
    }

    let drift = Math.abs(v.currentTime - target)
    if (looping) drift = Math.min(drift, dur - drift) // 0.1 s and 9.9 s are close on a 10 s loop
    if (drift > 0.3) v.currentTime = target

    if (p.playing && !ended) {
      if (v.paused) void v.play().catch(() => {})
    } else if (!v.paused) v.pause()
  })

  useEffect(() => {
    const v = ref.current!
    const run = (): void => sync.current()
    const meta = (): void => {
      onDuration?.(v.duration)
      run()
    }
    v.addEventListener('loadedmetadata', meta)
    const t = setInterval(run, 500)
    return () => {
      clearInterval(t)
      v.removeEventListener('loadedmetadata', meta)
    }
  }, [onDuration])

  // React straight away to play/pause/restart instead of waiting for the next check.
  useEffect(() => sync.current(), [playback.playing, playback.anchor, playback.positionMs, loop])

  useEffect(() => {
    if (ref.current) ref.current.volume = volume
  }, [volume])

  return (
    <video
      ref={ref}
      className="fill"
      style={{ objectFit: fit, width: '100%', height: '100%' }}
      src={src}
      loop={loop}
      muted={muted}
      preload="auto"
      playsInline
    />
  )
}
