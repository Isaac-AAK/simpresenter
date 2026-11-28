import type { CSSProperties } from 'react'
import type { LowerThird, ShowState } from '../../../shared/types'
import { currentSlide } from '../../../shared/slides'
import { Crossfade } from '../common/Crossfade'
import { FitText } from '../common/FitText'

const rgba = (hex: string, alpha: number): string => {
  const h = hex.replace('#', '')
  const n = parseInt(h.length === 3 ? h.replace(/./g, (c) => c + c) : h, 16)
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`
}

/** The bar's CSS background: a colour, a gradient (both colours at the bar's opacity), or nothing. */
function barBackground(lt: LowerThird): string {
  const a = rgba(lt.barColor, lt.barOpacity)
  switch (lt.barStyle) {
    case 'none':
      return 'transparent'
    case 'gradient':
      return lt.barAngle === 'fade'
        ? `linear-gradient(90deg, ${a} 0%, ${a} 35%, ${rgba(lt.barColor, 0)} 100%)`
        : `linear-gradient(${lt.barAngle}deg, ${a}, ${rgba(lt.barColor2, lt.barOpacity)})`
    default:
      return a
  }
}

/**
 * Livestream lower third: the live slide (scripture by default) in a bar near the bottom of a
 * transparent 1920×1080 frame, meant to be keyed over a camera shot via NDI or OBS.
 */
export function LowerThirdView({ state }: { state: ShowState }): React.JSX.Element {
  const lt = state.lowerThird
  const ref = state.textCleared ? null : currentSlide(state)
  const show =
    lt.visible && ref !== null && !ref.slide.image && ref.slide.text.trim() !== '' && (lt.content === 'all' || ref.item.kind === 'scripture')

  let reference: string | undefined
  if (show && lt.showReference) {
    reference = ref.item.kind === 'scripture' ? (ref.item.footer ?? ref.item.title) : ref.slide.label ? `${ref.item.title} · ${ref.slide.label}` : ref.item.title
  }

  const refSize = Math.round(lt.fontSize * 0.62)
  const noBar = lt.barStyle === 'none'
  const bar: CSSProperties = {
    left: (1920 - lt.width) / 2,
    width: lt.width,
    bottom: lt.bottom,
    height: lt.height,
    background: barBackground(lt),
    borderLeft: noBar ? 'none' : `10px solid ${lt.accentColor}`,
    fontFamily: lt.fontFamily
  }
  // Without a bar the text sits right on the camera shot: a shadow keeps it readable.
  const shadow = noBar ? '0 3px 10px rgba(0,0,0,.9), 0 0 3px rgba(0,0,0,.95)' : undefined
  const textStyle: CSSProperties = {
    top: reference ? refSize * 1.25 + 22 : 18,
    color: lt.textColor,
    textAlign: lt.align,
    justifyContent: lt.align === 'left' ? 'flex-start' : 'center',
    textShadow: shadow
  }

  return (
    <div className="lower-third">
      <Crossfade contentKey={show ? `${ref.item.id}:${ref.index}:${ref.slide.text}` : 'none'} ms={350} transition="fade">
        {show ? (
          <div className="lt-bar" style={bar}>
            {reference && (
              <div className="lt-ref" style={{ color: lt.accentColor, fontSize: refSize, textAlign: lt.align, textShadow: shadow }}>
                {reference}
              </div>
            )}
            <FitText className="lt-text" text={ref.slide.text} maxSize={lt.fontSize} minSize={18} style={textStyle} />
          </div>
        ) : null}
      </Crossfade>
    </div>
  )
}
