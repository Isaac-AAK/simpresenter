import { useEffect, useState } from 'react'
import { NDI_NAMES, playbackPosition, mediaUrl, type MediaFile, type ShowState } from '../../../shared/types'
import { formatSeconds } from '../../../shared/timers'
import { dispatch } from '../common/show'
import { OutputFrame } from '../common/OutputFrame'
import { useNow } from '../common/useNow'
import { LedView } from '../outputs/LedView'
import { FromPhones } from './FromPhones'
import { MediaDrop } from './MediaDrop'
import { openMediaPreview } from './MediaPreview'

const PRESETS: { label: string; w: number; h: number }[] = [
  { label: '1920×1080 (16:9)', w: 1920, h: 1080 },
  { label: '3840×2160 (4K)', w: 3840, h: 2160 },
  { label: '3840×1080 (32:9 wide)', w: 3840, h: 1080 },
  { label: '1920×1200 (16:10)', w: 1920, h: 1200 }
]

/** Video length in seconds, read from the file's metadata. */
function useDuration(media: MediaFile | undefined): number | null {
  const [duration, setDuration] = useState<number | null>(null)
  useEffect(() => {
    setDuration(null)
    if (!media || media.kind !== 'video') return
    const v = document.createElement('video')
    v.preload = 'metadata'
    v.onloadedmetadata = () => setDuration(v.duration)
    v.src = mediaUrl(media.id)
    return () => {
      v.removeAttribute('src')
      v.load()
    }
  }, [media])
  return duration
}

function NumberBox({ value, onCommit }: { value: number; onCommit: (n: number) => void }): React.JSX.Element {
  const [draft, setDraft] = useState(String(value))
  useEffect(() => setDraft(String(value)), [value])
  const commit = (): void => {
    const n = Number(draft)
    if (Number.isFinite(n) && n >= 64) onCommit(n)
    else setDraft(String(value))
  }
  return (
    <input
      className="px-input"
      value={draft}
      onChange={(e) => setDraft(e.target.value.replace(/[^\d]/g, ''))}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
    />
  )
}

function Transport({ state }: { state: ShowState }): React.JSX.Element {
  const { led } = state
  const live = led.live
  const media = live ? state.media.find((m) => m.id === live.mediaId) : undefined
  const duration = useDuration(media)
  const now = useNow(250)

  let timeText = ''
  if (live && media?.kind === 'video' && duration) {
    let pos = playbackPosition(live, now) / 1000
    pos = led.loop ? ((pos % duration) + duration) % duration : Math.min(pos, duration)
    timeText = `${formatSeconds(Math.floor(pos))} / ${formatSeconds(Math.round(duration))} · ${formatSeconds(Math.max(0, Math.ceil(duration - pos)))} left`
  }

  return (
    <div className="led-transport">
      <div className="led-now">
        {led.ndiSource ? (
          <>
            <span className="live-dot">LIVE</span>
            <span className="led-name">NDI: {led.ndiSource}</span>
          </>
        ) : media ? (
          <>
            <span className="live-dot">LIVE</span>
            <span className="led-name">{media.name}</span>
            {timeText && <span className="led-time">{timeText}</span>}
          </>
        ) : (
          <span className="muted">Nothing on the LED wall</span>
        )}
      </div>
      <div className="row">
        {media?.kind === 'video' &&
          (live?.playing ? (
            <button className="on" onClick={() => dispatch({ type: 'ledPause' })}>
              Pause
            </button>
          ) : (
            <button className="primary" onClick={() => dispatch({ type: 'ledPlay' })}>
              Play
            </button>
          ))}
        {media?.kind === 'video' && <button onClick={() => dispatch({ type: 'ledRestart' })}>Restart</button>}
        <button disabled={!live && !led.ndiSource} onClick={() => dispatch({ type: 'ledClear' })}>
          Clear LED
        </button>
        <div className="spacer" />
        <label className="inline">
          <input type="checkbox" checked={led.loop} onChange={(e) => dispatch({ type: 'ledSettings', patch: { loop: e.target.checked } })} />
          Loop
        </label>
        <label className="inline">
          <input type="checkbox" checked={led.muted} onChange={(e) => dispatch({ type: 'ledSettings', patch: { muted: e.target.checked } })} />
          Mute
        </label>
        <input
          type="range"
          min={0}
          max={100}
          title="Volume"
          disabled={led.muted}
          value={Math.round(led.volume * 100)}
          onChange={(e) => dispatch({ type: 'ledSettings', patch: { volume: Number(e.target.value) / 100 } })}
        />
      </div>
    </div>
  )
}

/** Playback controls for a video playing on the audience screen (as its background). */
function AudienceTransport({ state }: { state: ShowState }): React.JSX.Element | null {
  const bg = state.background
  const media = bg.kind === 'image' || bg.kind === 'video' ? state.media.find((m) => m.id === bg.mediaId) : undefined
  const duration = useDuration(media)
  const now = useNow(250)
  if (!media) return null
  const v = state.bgVideo
  let timeText = ''
  if (media.kind === 'video' && duration) {
    let pos = playbackPosition(v.playback, now) / 1000
    pos = v.loop ? ((pos % duration) + duration) % duration : Math.min(pos, duration)
    timeText = `${formatSeconds(Math.floor(pos))} / ${formatSeconds(Math.round(duration))} · ${formatSeconds(Math.max(0, Math.ceil(duration - pos)))} left`
  }
  const off = state.outputs.audience.kind === 'off'
  return (
    <div className="led-transport">
      <div className="led-now">
        <span className="live-dot">AUDIENCE</span>
        <span className="led-name">{media.name}</span>
        {state.backgroundCleared && <span className="warn-text">background cleared (F2)</span>}
        {timeText && <span className="led-time">{timeText}</span>}
      </div>
      {off && <p className="warn-text">The audience output is Off. Choose a screen or Window for “Audience” in the top bar.</p>}
      <div className="row">
        {media.kind === 'video' &&
          (v.playback.playing ? (
            <button className="on" onClick={() => dispatch({ type: 'bgVideo', command: 'pause' })}>
              Pause
            </button>
          ) : (
            <button className="primary" onClick={() => dispatch({ type: 'bgVideo', command: 'play' })}>
              Play
            </button>
          ))}
        {media.kind === 'video' && <button onClick={() => dispatch({ type: 'bgVideo', command: 'restart' })}>Restart</button>}
        <button onClick={() => dispatch({ type: 'setBackground', background: { kind: 'color', color: '#000000' } })}>Take off audience</button>
        <div className="spacer" />
        {media.kind === 'video' && (
          <>
            <label className="inline">
              <input type="checkbox" checked={v.loop} onChange={(e) => dispatch({ type: 'bgVideoSettings', patch: { loop: e.target.checked } })} />
              Loop
            </label>
            <label className="inline">
              <input type="checkbox" checked={!v.muted} onChange={(e) => dispatch({ type: 'bgVideoSettings', patch: { muted: !e.target.checked } })} />
              Sound
            </label>
            <input
              type="range"
              min={0}
              max={100}
              title="Volume"
              disabled={v.muted}
              value={Math.round(v.volume * 100)}
              onChange={(e) => dispatch({ type: 'bgVideoSettings', patch: { volume: Number(e.target.value) / 100 } })}
            />
          </>
        )}
      </div>
      <p className="hint">Slide text still shows on top. Clear text (F1) to show the video on its own.</p>
    </div>
  )
}

/** "STUDIO-PC (vMix - Output 1)" → { computer: "STUDIO-PC", source: "vMix - Output 1" }. */
function splitName(name: string): { computer: string; source: string } {
  const m = /^(.*?)\s*\(([^)]*)\)\s*$/.exec(name)
  return m ? { computer: m[1], source: m[2] } : { computer: '', source: name }
}

/** Which of our own outputs an NDI source is, e.g. "STUDIO-PC (SimPresenter - Audience)" → audience. */
function ownOutput(name: string): string | null {
  const { source } = splitName(name)
  const entry = Object.entries(NDI_NAMES).find(([, n]) => n === source)
  return entry ? entry[0] : null
}

/** NDI sources from other apps (OBS, vMix, NDI cameras, another computer…) to show on the audience screen or the LED wall. */
function NdiSources({ state }: { state: ShowState }): React.JSX.Element {
  const ready = state.ndiStatus === 'ready'
  const bg = state.background
  return (
    <>
      <div className="panel-head led-library-head">
        <h2>NDI sources</h2>
        <button disabled={!ready} onClick={() => window.stage.refreshNdiSources()}>
          Refresh
        </button>
      </div>
      {!ready ? (
        <div className="empty-note">{state.ndiStatus || 'NDI is starting…'}</div>
      ) : state.ndiSources.length === 0 ? (
        <div className="empty-note">
          No NDI sources found yet. Turn on NDI output in the other app (OBS: Tools → NDI Output settings; vMix: the NDI button on an output), on
          this network, then press Refresh.
        </div>
      ) : (
        <ul className="ndi-source-list">
          {state.ndiSources.map((s) => {
            const own = ownOutput(s)
            const onAudience = bg.kind === 'ndi' && bg.source === s
            const onLed = state.led.ndiSource === s
            return (
              <li key={s} className={onAudience || onLed ? 'live' : ''}>
                <span className="ndi-source-name" title={s}>
                  {/* NDI names are "COMPUTER (Source)": the source part matters most in a narrow column. */}
                  {splitName(s).source} <span className="muted">· {splitName(s).computer}</span>
                </span>
                <button
                  className={onAudience ? 'primary' : ''}
                  // Showing our own audience output on the audience screen would be a picture of itself, forever.
                  disabled={own === 'audience'}
                  title={onAudience ? 'Take it off the audience screen' : 'Show full screen on the audience screen (slide text still shows on top)'}
                  onClick={() =>
                    dispatch({ type: 'setBackground', background: onAudience ? { kind: 'color', color: '#000000' } : { kind: 'ndi', source: s } })
                  }
                >
                  {onAudience ? '● Audience' : '▶ Audience'}
                </button>
                <button
                  className={onLed ? 'primary' : ''}
                  disabled={own === 'led'}
                  title={onLed ? 'Take it off the LED wall' : 'Show on the LED wall'}
                  onClick={() => dispatch(onLed ? { type: 'ledClear' } : { type: 'ledShowNdi', source: s })}
                >
                  {onLed ? '● LED' : '▶ LED'}
                </button>
              </li>
            )
          })}
        </ul>
      )}
      {ready && <NdiSound state={state} />}
    </>
  )
}

/** Sound on/off and volume for the NDI source on each screen. */
function NdiSound({ state }: { state: ShowState }): React.JSX.Element {
  const { sound, volume } = state.ndi
  const screens = [
    { key: 'audience' as const, label: 'Audience screen' },
    { key: 'led' as const, label: 'LED wall' }
  ]
  return (
    <div className="ndi-sound">
      <span className="muted">Sound:</span>
      {screens.map(({ key, label }) => (
        <span key={key} className="ndi-sound-screen">
          <label className="inline">
            <input
              type="checkbox"
              checked={sound[key]}
              onChange={(e) => dispatch({ type: 'ndiSettings', patch: { sound: { ...sound, [key]: e.target.checked } } })}
            />
            {label}
          </label>
          <input
            type="range"
            min={0}
            max={100}
            title={`${label} volume`}
            disabled={!sound[key]}
            value={Math.round(volume[key] * 100)}
            onChange={(e) => dispatch({ type: 'ndiSettings', patch: { volume: { ...volume, [key]: Number(e.target.value) / 100 } } })}
          />
        </span>
      ))}
      <span className="hint">Off unless ticked: if the sound desk already gets this source, it would play twice.</span>
    </div>
  )
}

/** Center pane tab: the media library (images and videos for the audience screen or the LED wall), previews, playback and wall settings. */
export function LedPanel({ state }: { state: ShowState }): React.JSX.Element {
  const { led } = state
  const preset = PRESETS.find((p) => p.w === led.width && p.h === led.height)

  return (
    <div className="led-panel">
      <div className="led-top">
        <div
          className="led-preview"
          // Keep the wall's shape: never taller than 360px, so cap the width to match.
          style={{ aspectRatio: `${led.width} / ${led.height}`, maxWidth: `${(360 * led.width) / led.height}px` }}
        >
          <OutputFrame width={led.width} height={led.height}>
            <LedView state={state} preview />
          </OutputFrame>
        </div>
        <div className="led-settings">
          <h3>LED wall</h3>
          <label>
            Size
            <select
              value={preset ? `${preset.w}x${preset.h}` : 'custom'}
              onChange={(e) => {
                const p = PRESETS.find((x) => `${x.w}x${x.h}` === e.target.value)
                if (p) dispatch({ type: 'ledSettings', patch: { width: p.w, height: p.h } })
              }}
            >
              {PRESETS.map((p) => (
                <option key={p.label} value={`${p.w}x${p.h}`}>
                  {p.label}
                </option>
              ))}
              <option value="custom">Custom…</option>
            </select>
          </label>
          <div className="row px-row">
            <NumberBox value={led.width} onCommit={(n) => dispatch({ type: 'ledSettings', patch: { width: n } })} />
            ×
            <NumberBox value={led.height} onCommit={(n) => dispatch({ type: 'ledSettings', patch: { height: n } })} />
            px
          </div>
          <label>
            Fit
            <select value={led.fit} onChange={(e) => dispatch({ type: 'ledSettings', patch: { fit: e.target.value as typeof led.fit } })}>
              <option value="cover">Fill wall (crop edges)</option>
              <option value="contain">Fit inside (bars)</option>
              <option value="fill">Stretch</option>
            </select>
          </label>
          <label className="check-row">
            <input
              type="checkbox"
              checked={!!led.showText}
              onChange={(e) => dispatch({ type: 'ledSettings', patch: { showText: e.target.checked } })}
            />
            Show slide text (scripture, songs) on the wall
          </label>
          <p className="hint">Use your LED processor's input resolution. Choose the LED output screen in the top bar.</p>
        </div>
      </div>

      <AudienceTransport state={state} />
      <Transport state={state} />

      <NdiSources state={state} />

      <FromPhones state={state} />

      <MediaDrop>
      <div className="panel-head led-library-head">
        <h2>Media</h2>
        <span className="muted">or drop files here</span>
        <button onClick={() => void window.stage.importMedia(['image', 'video'])}>+ Add images / videos</button>
      </div>
      {state.media.every((m) => m.hidden) ? (
        <div className="empty-note">
          Add images or videos (MP4, MOV, WebM), or drop any number of them here from Explorer, then send each one to the Audience screen or the LED wall.
        </div>
      ) : (
        <div className="led-grid">
          {state.media.filter((m) => !m.hidden).map((m) => {
            const isLive = led.live?.mediaId === m.id
            const bg = state.background
            const onAudience = (bg.kind === 'image' || bg.kind === 'video') && bg.mediaId === m.id
            return (
              <div key={m.id} className={`led-card ${isLive || onAudience ? 'live' : ''}`}>
                <button
                  type="button"
                  className="led-thumb"
                  title="Preview"
                  aria-label={`Preview ${m.name}`}
                  onClick={() => openMediaPreview(m.id)}
                  // Space presses this button; don't let it also move the live slides.
                  onKeyDown={(e) => e.key === ' ' && e.stopPropagation()}
                >
                  {m.kind === 'image' ? (
                    <img src={mediaUrl(m.id)} alt="" loading="lazy" />
                  ) : (
                    // #t=0.5 shows a frame from half a second in as the thumbnail.
                    <video src={`${mediaUrl(m.id)}#t=0.5`} preload="metadata" muted tabIndex={-1} />
                  )}
                  <span className="kind-badge">{m.kind === 'video' ? '▶ Video' : 'Image'}</span>
                  <span className="preview-badge">⤢ Preview</span>
                </button>
                <div className="send-row">
                  <button
                    className={onAudience ? 'primary' : ''}
                    title="Show full screen on the audience screen (videos play with sound)"
                    onClick={() => dispatch({ type: 'setBackground', background: { kind: m.kind, mediaId: m.id }, sound: true })}
                  >
                    {onAudience ? '● Audience' : '▶ Audience'}
                  </button>
                  <button className={isLive ? 'primary' : ''} title="Show on the LED wall" onClick={() => dispatch({ type: 'ledShow', mediaId: m.id })}>
                    {isLive ? '● LED' : '▶ LED'}
                  </button>
                </div>
                <div className="led-card-foot">
                  <span className="led-card-name" title={m.name}>
                    {m.name}
                  </span>
                  <button
                    className="led-remove"
                    title="Remove from library (doesn't delete the file)"
                    onClick={() => dispatch({ type: 'removeMedia', id: m.id })}
                  >
                    ✕
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      )}
      </MediaDrop>
    </div>
  )
}
