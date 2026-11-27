import { useEffect, useRef, useState } from 'react'

/** Live picture from a webcam or HDMI/SDI capture card. */
export function CameraVideo({ deviceId }: { deviceId: string }): React.JSX.Element {
  const ref = useRef<HTMLVideoElement>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let stream: MediaStream | null = null
    let cancelled = false
    setError(null)
    navigator.mediaDevices
      .getUserMedia({
        audio: false,
        video: { deviceId: { exact: deviceId }, width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 60 } }
      })
      .then((s) => {
        if (cancelled) return s.getTracks().forEach((t) => t.stop())
        stream = s
        if (ref.current) ref.current.srcObject = s
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
    return () => {
      cancelled = true
      stream?.getTracks().forEach((t) => t.stop())
    }
  }, [deviceId])

  if (error) return <div className="fill source-error">Camera unavailable: {error}</div>
  return <video ref={ref} className="fill" style={{ objectFit: 'cover', width: '100%', height: '100%' }} autoPlay muted playsInline />
}

export interface CameraInfo {
  deviceId: string
  label: string
}

/** Video input devices. Asks for camera permission once so device names are available. */
export async function listCameras(): Promise<CameraInfo[]> {
  let devices = await navigator.mediaDevices.enumerateDevices()
  if (devices.some((d) => d.kind === 'videoinput' && !d.label)) {
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: true })
      s.getTracks().forEach((t) => t.stop())
      devices = await navigator.mediaDevices.enumerateDevices()
    } catch {
      // no permission or no camera: fall through with what we have
    }
  }
  return devices
    .filter((d) => d.kind === 'videoinput')
    .map((d, i) => ({ deviceId: d.deviceId, label: d.label || `Camera ${i + 1}` }))
}
