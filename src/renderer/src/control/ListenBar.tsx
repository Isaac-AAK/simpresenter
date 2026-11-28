import { useEffect, useRef, useState } from 'react'
import type { HeardVerse, ShowState } from '../../../shared/types'
import { dispatch } from '../common/show'
import { useNow } from '../common/useNow'
import { onCapture, useInputs } from './listenInput'
import { openInBibleTab, putScriptureLive } from './scripture'

function ago(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000))
  if (s < 60) return `${s}s`
  return `${Math.floor(s / 60)}m`
}

/** Input level while listening, so the operator can see it hears the preacher. */
function LevelMeter({ on }: { on: boolean }): React.JSX.Element {
  const [level, setLevel] = useState(0)
  // The Windows default input reports its level from the speech helper; a chosen input from the capture here.
  useEffect(() => window.stage.onListenLevel(setLevel), [])
  useEffect(() => onCapture((e) => 'level' in e && setLevel(e.level)), [])
  return (
    <span className="listen-meter" title="Microphone level">
      <span style={{ width: `${on ? Math.min(100, level) : 0}%` }} />
    </span>
  )
}

/**
 * Listen for Bible references in the Bible tab: Listen on/off, the microphone level, "Auto go live",
 * and the references heard so far (click one to put it live).
 */
export function ListenBar({ state }: { state: ShowState }): React.JSX.Element {
  const { listen, listenStatus, heard } = state
  const now = useNow(5000)
  const [error, setError] = useState('')
  const [inputError, setInputError] = useState('')
  useEffect(() => onCapture((e) => 'error' in e && setInputError(e.error)), [])
  const inputs = useInputs()
  const missing = !!listen.deviceId && inputs.length > 0 && !inputs.some((d) => d.deviceId === listen.deviceId)
  const listening = listen.enabled && listenStatus === 'listening'
  const problem = listenStatus && listenStatus !== 'listening' && listenStatus !== 'Starting…' ? listenStatus : ''

  const bibleItem = state.items.find((i) => i.bibleLive)
  const liveTitle = bibleItem && state.live.itemId === bibleItem.id && !state.textCleared ? bibleItem.title : null
  const isLive = (h: HeardVerse): boolean => !!liveTitle && liveTitle.startsWith(`${h.label} (`)

  const pick = (h: HeardVerse): void => {
    setError('')
    // A whole chapter ("Psalm 23") just opens below, to pick verses from; a passage goes live.
    if (h.label.includes(':')) void putScriptureLive(h.label).then((e) => e && setError(e))
    else openInBibleTab(h.label)
  }

  return (
    <div className={`listen-bar ${listening ? 'on' : ''}`}>
      <button
        className={listen.enabled ? 'on' : ''}
        title={
          listen.enabled
            ? 'Stop listening'
            : 'Listen to the preacher (Windows default microphone) and pick out Bible references. Works offline; nothing is recorded.'
        }
        onClick={() => {
          setError('')
          dispatch({ type: 'listenSettings', patch: { enabled: !listen.enabled } })
        }}
      >
        {listen.enabled ? '● Listening' : '🎙 Listen'}
      </button>
      <select
        className="listen-input"
        title="What to listen to: the preacher's microphone, or the sound desk's feed"
        value={listen.deviceId}
        onChange={(e) => {
          setInputError('')
          const d = inputs.find((x) => x.deviceId === e.target.value)
          dispatch({ type: 'listenSettings', patch: { deviceId: d?.deviceId ?? '', deviceLabel: d?.label ?? '' } })
        }}
      >
        <option value="">Windows default input</option>
        {inputs.map((d) => (
          <option key={d.deviceId} value={d.deviceId}>
            {d.label}
          </option>
        ))}
        {missing && <option value={listen.deviceId}>{listen.deviceLabel || 'Chosen input'} (not connected)</option>}
      </select>
      <LevelMeter on={listen.enabled} />
      <label className="inline" title="Put a clearly heard verse live straight away. Unclear ones and whole chapters still wait for a click.">
        <input type="checkbox" checked={listen.autoLive} onChange={(e) => dispatch({ type: 'listenSettings', patch: { autoLive: e.target.checked } })} />
        Auto go live
      </label>
      <div className="heard-list">
        {listen.enabled && !problem && heard.length === 0 && (
          <span className="muted">{listenStatus === 'listening' ? 'Listening for references like “John chapter three verse sixteen”…' : 'Starting…'}</span>
        )}
        {heard.map((h) => (
          <button
            key={h.id}
            className={`heard ${h.sure ? 'sure' : 'unsure'} ${isLive(h) ? 'live' : ''}`}
            title={`${h.sure ? 'Heard clearly' : 'Not sure – check before using'} (${Math.round(h.confidence * 100)}%). ${
              h.label.includes(':') ? 'Click to put it live.' : 'Click to open the chapter.'
            }`}
            onClick={() => pick(h)}
          >
            {h.label}
            <span className="heard-age">{ago(now - h.at)}</span>
          </button>
        ))}
      </div>
      {heard.length > 0 && (
        <button className="link" onClick={() => dispatch({ type: 'clearHeard' })}>
          Clear
        </button>
      )}
      {(problem || error || (listen.enabled && inputError)) && <span className="warn-text">{problem || error || inputError}</span>}
    </div>
  )
}

/**
 * With "Auto go live" on, put each clearly heard verse live as it arrives. Lives in the control window's root,
 * so it works whichever tab is open. Verses heard before the window opened are left alone.
 */
export function useAutoLive(state: ShowState | null): void {
  const seen = useRef<string | null | undefined>(undefined)
  const heard = state?.heard
  useEffect(() => {
    if (!state?.heard) return
    const newest = state.heard[0]
    if (seen.current === undefined) {
      seen.current = newest?.id ?? null
      return
    }
    if (!newest || newest.id === seen.current) return
    seen.current = newest.id
    if (state.listen?.autoLive && newest.sure) void putScriptureLive(newest.label)
  }, [heard]) // eslint-disable-line react-hooks/exhaustive-deps
}
