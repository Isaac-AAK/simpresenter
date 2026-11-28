import { NDI_NAMES, type OutputMode, type OutputName, type ShowState } from '../../../shared/types'
import { dispatch } from '../common/show'

export function modeValue(mode: OutputMode): string {
  return mode.kind === 'display' ? `display:${mode.displayId}` : mode.kind
}

export function parseMode(value: string): OutputMode {
  if (value.startsWith('display:')) return { kind: 'display', displayId: Number(value.slice(8)) }
  return value === 'window' ? { kind: 'window' } : { kind: 'off' }
}

function OutputPicker({ state, name, label }: { state: ShowState; name: OutputName; label: string }): React.JSX.Element {
  const mode = state.outputs[name]
  const missing = mode.kind === 'display' && !state.displays.some((d) => d.id === mode.displayId)
  const ndiOn = state.ndi.send[name]
  const ndiReady = state.ndiStatus === 'ready'
  // Sending the audience over NDI counts as showing it (e.g. a livestream-only service).
  const audienceOff = name === 'audience' && mode.kind === 'off' && !ndiOn
  return (
    <label className={`output-picker ${audienceOff ? 'off-warning' : ''}`} title={audienceOff ? 'Nothing is being shown to the audience' : undefined}>
      <span>{label}</span>
      <select value={modeValue(mode)} onChange={(e) => dispatch({ type: 'setOutput', output: name, mode: parseMode(e.target.value) })}>
        <option value="off">Off</option>
        <option value="window">Window</option>
        {state.displays.map((d, i) => (
          <option key={d.id} value={`display:${d.id}`}>
            Screen {i + 1}: {d.label} ({d.width}×{d.height}){d.primary ? ' · main' : ''}
          </option>
        ))}
        {missing && <option value={modeValue(mode)}>Disconnected screen</option>}
      </select>
      {missing && <em className="warn">not connected</em>}
      <button
        type="button"
        className={`ndi-toggle ${ndiOn ? 'on' : ''}`}
        disabled={!ndiReady && !ndiOn}
        title={
          ndiReady
            ? `${ndiOn ? 'Stop sending' : 'Send'} the ${label.toLowerCase()} output as the NDI source “${NDI_NAMES[name]}”`
            : state.ndiStatus || 'NDI is starting…'
        }
        onClick={(e) => {
          e.preventDefault()
          dispatch({ type: 'ndiSettings', patch: { send: { ...state.ndi.send, [name]: !ndiOn } } })
        }}
      >
        NDI
      </button>
    </label>
  )
}

export function Toolbar({ state }: { state: ShowState }): React.JSX.Element {
  return (
    <header className="toolbar">
      <div className="brand">SimPresenter</div>
      <OutputPicker state={state} name="audience" label="Audience" />
      <OutputPicker state={state} name="stage" label="Stage" />
      <OutputPicker state={state} name="led" label="LED" />
      <button onClick={() => window.stage.identifyDisplays()} title="Show a number on every screen">
        Identify screens
      </button>
      <div className="spacer" />
      <button className={state.textCleared ? 'on' : ''} onClick={() => dispatch({ type: 'clearText' })} title="F1">
        Clear text <kbd>F1</kbd>
      </button>
      <button className={state.backgroundCleared ? 'on' : ''} onClick={() => dispatch({ type: 'clearBackground' })} title="F2">
        Clear background <kbd>F2</kbd>
      </button>
      <button onClick={() => dispatch({ type: 'clearAll' })} title="F3">
        Clear all <kbd>F3</kbd>
      </button>
      <button className={`black ${state.black ? 'on' : ''}`} onClick={() => dispatch({ type: 'toggleBlack' })} title="Esc">
        {state.black ? 'Unblack' : 'Black'} <kbd>Esc</kbd>
      </button>
    </header>
  )
}
