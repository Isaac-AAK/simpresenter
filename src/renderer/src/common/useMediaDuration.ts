import { useEffect, useState } from 'react'
import { mediaUrl } from '../../../shared/types'

/** A video's length in seconds, read from its metadata (null until known or for non-videos). */
export function useMediaDuration(mediaId: string | null | undefined, isVideo: boolean): number | null {
  const [duration, setDuration] = useState<number | null>(null)
  useEffect(() => {
    setDuration(null)
    if (!mediaId || !isVideo) return
    const v = document.createElement('video')
    v.preload = 'metadata'
    v.onloadedmetadata = () => setDuration(v.duration)
    v.src = mediaUrl(mediaId)
    return () => {
      v.removeAttribute('src')
      v.load()
    }
  }, [mediaId, isVideo])
  return duration
}
