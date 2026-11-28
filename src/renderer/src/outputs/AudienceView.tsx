import type { CSSProperties } from 'react'
import { colorCss, mediaUrl, type Background, type ShowState } from '../../../shared/types'
import { currentSlide } from '../../../shared/slides'
import { CameraVideo } from '../common/CameraVideo'
import { Crossfade } from '../common/Crossfade'
import { FitText } from '../common/FitText'
import { NdiAudio, NdiVideo } from '../common/NdiVideo'
import { SyncedVideo } from '../common/SyncedVideo'

function backgroundKey(bg: Background): string {
  switch (bg.kind) {
    case 'color':
      return `color:${colorCss(bg)}`
    case 'image':
    case 'video':
      return `${bg.kind}:${bg.mediaId}`
    case 'camera':
      return `camera:${bg.deviceId}`
    case 'ndi':
      return `ndi:${bg.source}`
  }
}

function BackgroundLayer({ state, preview }: { state: ShowState; preview: boolean }): React.JSX.Element | null {
  const bg = state.background
  switch (bg.kind) {
    case 'color':
      return <div className="fill" style={{ background: colorCss(bg) }} />
    case 'image':
      return <img className="fill cover" src={mediaUrl(bg.mediaId)} alt="" />
    case 'video':
      return (
        <SyncedVideo
          src={mediaUrl(bg.mediaId)}
          playback={state.bgVideo.playback}
          loop={state.bgVideo.loop}
          muted={preview || state.bgVideo.muted}
          volume={state.bgVideo.volume}
          fit="cover"
        />
      )
    case 'camera':
      // The preview doesn't open the camera too: some capture cards only allow one user at a time.
      return preview ? <div className="fill source-placeholder">📷 {bg.label}</div> : <CameraVideo deviceId={bg.deviceId} />
    case 'ndi':
      return (
        <>
          <NdiVideo source={bg.source} />
          {/* Sound plays on the screen itself, not in the control-window preview. */}
          {!preview && state.ndi.sound.audience && <NdiAudio source={bg.source} volume={state.ndi.volume.audience} />}
        </>
      )
  }
}

interface Props {
  state: ShowState
  /** Control-window preview: muted, and doesn't grab cameras. */
  preview?: boolean
  /** Transparent background, for NDI key+fill or an OBS browser source. */
  alpha?: boolean
}

/** The live slide (text with footer, or a picture) with its transitions, on a 1920×1080 canvas. Also used on the LED wall. */
export function SlideLayer({ state, alpha = false, textOnly = false }: { state: ShowState; alpha?: boolean; textOnly?: boolean }): React.JSX.Element {
  const { theme } = state
  const live = state.textCleared ? null : currentSlide(state)
  // textOnly (the LED wall's "Show slide text"): picture slides (PowerPoint, photos) don't cover the wall's own picture.
  const ref = textOnly && live?.slide.image ? null : live
  const slide = ref?.slide
  const footer = ref?.item.footer

  const textStyle: CSSProperties = {
    inset: theme.margin,
    bottom: footer ? theme.margin + theme.footerSize * 1.6 : theme.margin,
    fontFamily: theme.fontFamily,
    color: theme.color,
    textAlign: theme.align,
    justifyContent: theme.align === 'left' ? 'flex-start' : theme.align === 'right' ? 'flex-end' : 'center',
    alignItems: theme.valign === 'top' ? 'flex-start' : theme.valign === 'bottom' ? 'flex-end' : 'center',
    textTransform: theme.uppercase ? 'uppercase' : 'none',
    textShadow: theme.shadow ? '0 4px 14px rgba(0,0,0,.85), 0 0 3px rgba(0,0,0,.9)' : 'none'
  }
  const footerStyle: CSSProperties = {
    left: theme.margin,
    right: theme.margin,
    bottom: theme.margin * 0.5,
    fontFamily: theme.fontFamily,
    fontSize: theme.footerSize,
    color: theme.color,
    textAlign: theme.align,
    textShadow: textStyle.textShadow
  }
  const slideKey = ref ? `${ref.item.id}:${ref.index}:${slide?.text}:${slide?.image}` : 'none'

  return (
    <Crossfade contentKey={slideKey} ms={theme.transitionMs} transition={theme.transition}>
        {slide?.image ? (
          <img className="fill" style={{ objectFit: 'contain', width: '100%', height: '100%', background: alpha ? 'transparent' : '#000' }} src={mediaUrl(slide.image)} alt="" />
        ) : slide ? (
          <>
            <FitText text={slide.text} maxSize={theme.fontSize} style={textStyle} className="slide-text" />
            {footer && (
              <div className="slide-footer" style={footerStyle}>
                {footer}
              </div>
            )}
          </>
        ) : null}
    </Crossfade>
  )
}

/** What the audience sees: background → slide (text or picture) → black-out, on a 1920×1080 canvas. */
export function AudienceView({ state, preview = false, alpha = false }: Props): React.JSX.Element {
  const { theme } = state
  return (
    <div className="audience">
      {!alpha && (
        <Crossfade contentKey={state.backgroundCleared ? 'none' : backgroundKey(state.background)} ms={theme.transitionMs} transition={theme.transition}>
          {state.backgroundCleared ? null : <BackgroundLayer state={state} preview={preview} />}
        </Crossfade>
      )}
      <SlideLayer state={state} alpha={alpha} />
      <div className="fill black-out" style={{ opacity: state.black ? 1 : 0, transitionDuration: `${theme.transitionMs}ms` }} />
    </div>
  )
}
