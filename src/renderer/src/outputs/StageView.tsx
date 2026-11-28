import type { ReactNode } from 'react'
import { mediaUrl, playbackPosition, type Playback, type ShowState, type Slide, type StageBlock } from '../../../shared/types'
import { currentSlide, slideAfter } from '../../../shared/slides'
import { fillTimerToken, formatSeconds, formatTimer, timerStatus, timerValue } from '../../../shared/timers'
import { FitText } from '../common/FitText'
import { useMediaDuration } from '../common/useMediaDuration'
import { useNow } from '../common/useNow'

const W = 1920
const H = 1080

function SlideContent({ slide, maxSize, className }: { slide: Slide; maxSize: number; className?: string }): React.JSX.Element {
  if (slide.image) return <img className="fill" style={{ objectFit: 'contain', width: '100%', height: '100%' }} src={mediaUrl(slide.image)} alt="" />
  return <FitText text={slide.text} maxSize={maxSize} className={className} />
}

/** Time left in whatever video is playing: the LED wall first, then the audience background. */
function useVideoTimeLeft(state: ShowState, now: number): { label: string; left: number } | null {
  const led = state.led.live
  const ledMedia = led ? state.media.find((m) => m.id === led.mediaId) : undefined
  const bg = state.background.kind === 'video' && !state.backgroundCleared ? state.background : null
  const ledDur = useMediaDuration(ledMedia?.id, ledMedia?.kind === 'video')
  const bgDur = useMediaDuration(bg?.mediaId, !!bg)
  const left = (p: Playback, dur: number, loop: boolean): number => {
    const pos = playbackPosition(p, now) / 1000
    return loop ? dur - (((pos % dur) + dur) % dur) : Math.max(0, dur - pos)
  }
  if (led && ledDur) return { label: `LED · ${ledMedia!.name}`, left: left(led, ledDur, state.led.loop) }
  if (bg && bgDur) return { label: 'Background video', left: left(state.bgVideo.playback, bgDur, state.bgVideo.loop) }
  return null
}

/** Confidence monitor: blocks arranged by the stage layout (clock, timer, current/next slide, message, …). */
export function StageView({ state }: { state: ShowState }): React.JSX.Element {
  const now = useNow()
  const cur = currentSlide(state)
  const next = slideAfter(state, cur)
  const timer = state.timers.find((t) => t.id === state.stageTimerId)
  const message = fillTimerToken(state.stageMessage, timer, now)
  const video = useVideoTimeLeft(state, now)

  const timerFull = !!timer && state.stageTimerFull
  const timerView = (maxSize: number): ReactNode => {
    if (!timer) return null
    const value = timerValue(timer, now)
    const st = timerStatus(timer, value)
    return (
      <div className={`stage-timer ${st}`}>
        <div className="stage-timer-name">
          {timer.name}
          {!timer.running && timer.kind !== 'toTime' && <span className="paused"> · paused</span>}
        </div>
        <div className="stage-timer-box">
          <FitText className="stage-timer-value" maxSize={maxSize} text={formatTimer(timer, value)} />
        </div>
      </div>
    )
  }

  const render = (b: StageBlock): ReactNode => {
    switch (b.type) {
      case 'clock':
        return (
          <FitText
            className="stage-clock"
            maxSize={400}
            text={new Date(now).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' })}
          />
        )
      case 'timer':
        return timerFull ? null : timerView(600)
      case 'current':
        return cur ? <SlideContent slide={cur.slide} maxSize={120} className="stage-current" /> : <div className="stage-empty">Nothing live</div>
      case 'next':
        return (
          <div className="stage-next">
            <div className="stage-label">
              NEXT{next?.slide.label ? ` · ${next.slide.label}` : ''}
              {next && next.item.id !== cur?.item.id ? ` · ${next.item.title}` : ''}
            </div>
            <div className="stage-next-box">{next ? <SlideContent slide={next.slide} maxSize={80} className="stage-next-text" /> : <div className="stage-empty">—</div>}</div>
          </div>
        )
      case 'message':
        return message && !state.stageMessageFull ? (
          <div className="stage-message">
            <FitText text={message} maxSize={110} />
          </div>
        ) : null
      case 'title':
        return cur ? <FitText className="stage-title" maxSize={56} text={cur.slide.label ? `${cur.item.title} · ${cur.slide.label}` : cur.item.title} /> : null
      case 'status': {
        const status = state.black ? 'SCREEN BLACK' : state.textCleared ? 'TEXT CLEARED' : state.backgroundCleared ? 'BACKGROUND CLEARED' : null
        return status ? <div className="stage-status">{status}</div> : null
      }
      case 'notes':
        // Speaker notes of the live slide (imported presentations); long notes shrink to fit.
        return cur?.slide.notes ? (
          <div className="stage-next stage-notes">
            <div className="stage-label">NOTES</div>
            <div className="stage-next-box">
              <FitText text={cur.slide.notes} maxSize={64} className="stage-notes-text" />
            </div>
          </div>
        ) : null
      case 'videoTime':
        return video ? (
          <div className="stage-video">
            <div className="stage-timer-name">{video.label}</div>
            <div className="stage-timer-box">
              <FitText className={`stage-timer-value ${video.left <= 10 ? 'over' : video.left <= 30 ? 'warn' : ''}`} maxSize={600} text={`-${formatSeconds(Math.ceil(video.left))}`} />
            </div>
          </div>
        ) : null
    }
  }

  return (
    <div className="stage">
      {state.stageLayout.map((b) => (
        <div key={b.id} className={`stage-block block-${b.type}`} style={{ left: b.x * W, top: b.y * H, width: b.w * W, height: b.h * H }}>
          {render(b)}
        </div>
      ))}
      {timerFull && (
        <div className="stage-timer-full">
          {timerView(1000)}
          {message && !state.stageMessageFull && (
            <div className="stage-timer-full-message">
              <FitText text={message} maxSize={110} />
            </div>
          )}
        </div>
      )}
      {message && state.stageMessageFull && (
        <div className="stage-message-full">
          <FitText text={message} maxSize={420} />
        </div>
      )}
    </div>
  )
}
