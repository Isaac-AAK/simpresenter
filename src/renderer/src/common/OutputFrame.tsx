import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'

interface Props {
  children: ReactNode
  /** Canvas size in pixels; content is laid out at this size and scaled to fit. */
  width?: number
  height?: number
  /** No black behind the canvas (for a layer drawn over other content). */
  transparent?: boolean
}

/**
 * A fixed-size canvas (1920×1080 unless told otherwise) scaled to fit its container,
 * so outputs and previews look identical whatever the window or monitor size.
 */
export function OutputFrame({ children, width = 1920, height = 1080, transparent = false }: Props): React.JSX.Element {
  const host = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(0)

  useLayoutEffect(() => {
    const el = host.current!
    const update = (): void => setScale(Math.min(el.clientWidth / width, el.clientHeight / height))
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [width, height])

  return (
    <div ref={host} className={transparent ? 'frame-host see-through' : 'frame-host'}>
      <div className="frame" style={{ width, height, transform: `translate(-50%, -50%) scale(${scale})` }}>
        {children}
      </div>
    </div>
  )
}
