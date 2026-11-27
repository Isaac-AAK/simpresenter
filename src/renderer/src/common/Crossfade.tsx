import { useEffect, useState, type ReactNode } from 'react'
import type { Transition } from '../../../shared/types'

interface Layer {
  key: string
  node: ReactNode
  leaving: boolean
}

const ANIM: Record<Transition, [enter: string, leave: string]> = {
  cut: ['none', 'none'],
  fade: ['fade-in', 'fade-out'],
  zoom: ['zoom-in', 'fade-out'],
  slide: ['slide-in', 'slide-out']
}

/**
 * Transitions between content whenever `contentKey` changes: the old content animates out
 * while the new one animates in.
 */
export function Crossfade({
  contentKey,
  ms,
  transition = 'fade',
  children
}: {
  contentKey: string
  ms: number
  transition?: Transition
  children: ReactNode
}): React.JSX.Element {
  const [layers, setLayers] = useState<Layer[]>([{ key: contentKey, node: children, leaving: false }])

  useEffect(() => {
    setLayers((prev) => {
      const last = prev[prev.length - 1]
      if (last && last.key === contentKey) {
        return prev.map((l) => (l.key === contentKey ? { ...l, node: children } : l))
      }
      return [
        ...prev.filter((l) => l.key !== contentKey).map((l) => ({ ...l, leaving: true })),
        { key: contentKey, node: children, leaving: false }
      ]
    })
  }, [contentKey, children])

  const duration = transition === 'cut' ? 0 : ms
  useEffect(() => {
    const t = setTimeout(() => setLayers((prev) => prev.filter((l) => !l.leaving)), duration + 50)
    return () => clearTimeout(t)
  }, [contentKey, duration])

  const [enter, leave] = ANIM[transition]
  return (
    <>
      {layers.map((l) => (
        <div
          key={l.key}
          className="layer"
          style={{
            animation: duration ? `${l.leaving ? leave : enter} ${duration}ms ease forwards` : undefined,
            visibility: !duration && l.leaving ? 'hidden' : undefined
          }}
        >
          {l.node}
        </div>
      ))}
    </>
  )
}
