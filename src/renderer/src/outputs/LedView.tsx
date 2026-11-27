import { mediaUrl, type ShowState } from '../../../shared/types'
import { Crossfade } from '../common/Crossfade'
import { SyncedVideo } from '../common/SyncedVideo'

/** What the LED wall shows: one image or video at the wall's own resolution. */
export function LedView({ state, preview = false }: { state: ShowState; preview?: boolean }): React.JSX.Element {
  const { led } = state
  const live = led.live
  const media = live ? state.media.find((m) => m.id === live.mediaId) : undefined

  return (
    <div className="led">
      <Crossfade contentKey={media?.id ?? 'none'} ms={state.theme.transitionMs} transition={state.theme.transition}>
        {media && live ? (
          media.kind === 'image' ? (
            <img className="fill" style={{ objectFit: led.fit, width: '100%', height: '100%' }} src={mediaUrl(media.id)} alt="" />
          ) : (
            <SyncedVideo src={mediaUrl(media.id)} playback={live} loop={led.loop} muted={preview || led.muted} volume={led.volume} fit={led.fit} />
          )
        ) : null}
      </Crossfade>
    </div>
  )
}
