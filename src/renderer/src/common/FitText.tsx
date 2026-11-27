import { useLayoutEffect, useRef, type CSSProperties } from 'react'

interface Props {
  text: string
  maxSize: number
  minSize?: number
  className?: string
  style?: CSSProperties
}

/** Text that shrinks its font size (never grows past `maxSize`) until it fits its box. */
export function FitText({ text, maxSize, minSize = 20, className, style }: Props): React.JSX.Element {
  const box = useRef<HTMLDivElement>(null)
  const inner = useRef<HTMLDivElement>(null)
  const styleKey = JSON.stringify(style)

  useLayoutEffect(() => {
    const outer = box.current!
    const el = inner.current!
    const fits = (size: number): boolean => {
      el.style.fontSize = `${size}px`
      return el.scrollHeight <= outer.clientHeight && el.scrollWidth <= outer.clientWidth
    }
    if (fits(maxSize)) return
    let lo = minSize
    let hi = maxSize
    while (hi - lo > 1) {
      const mid = Math.floor((lo + hi) / 2)
      if (fits(mid)) lo = mid
      else hi = mid
    }
    fits(lo)
  }, [text, maxSize, minSize, styleKey])

  return (
    <div ref={box} className={`fit-box ${className ?? ''}`} style={style}>
      <div ref={inner} className="fit-inner">
        {text}
      </div>
    </div>
  )
}
