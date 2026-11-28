import { mediaUrl, type ShowState } from '../../../shared/types'
import { Crossfade } from '../common/Crossfade'
import { NdiAudio, NdiVideo } from '../common/NdiVideo'
import { OutputFrame } from '../common/OutputFrame'
import { SlideLayer } from './AudienceView'
import { SyncedVideo } from '../common/SyncedVideo'

/** What the LED wall shows: one image, video or NDI source at the wall's own resolution, and optionally the live slide text. */
export function LedView({ state, preview = false }: { state: ShowState; preview?: boolean }): React.JSX.Element {
  const { led } = state
  const live = led.live
  const media = live ? state.media.find((m) => m.id === live.mediaId) : undefined
  const ndi = led.ndiSource

  return (
    <div className="led">
      <Crossfade contentKey={ndi ? `ndi:${ndi}` : (media?.id ?? 'none')} ms={state.theme.transitionMs} transition={state.theme.transition}>
        {ndi ? (
          <>
            <NdiVideo source={ndi} fit={led.fit} />
            {!preview && state.ndi.sound.led && <NdiAudio source={ndi} volume={state.ndi.volume.led} />}
          </>
        ) : media && live ? (
          media.kind === 'image' ? (
            <img className="fill" style={{ objectFit: led.fit, width: '100%', height: '100%' }} src={mediaUrl(media.id)} alt="" />
          ) : (
            <SyncedVideo src={mediaUrl(media.id)} playback={live} loop={led.loop} muted={preview || led.muted} volume={led.volume} fit={led.fit} />
          )
        ) : null}
      </Crossfade>
      {led.showText && !state.black && (
        // Laid out like the audience screen (1920×1080) and scaled to fit the wall's height, centred on wide walls.
        <div className="fill">
          <OutputFrame transparent>
            <SlideLayer state={state} textOnly />
          </OutputFrame>
        </div>
      )}
    </div>
  )
}
