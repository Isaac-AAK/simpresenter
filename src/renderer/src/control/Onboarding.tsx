import { useEffect, useRef, useState } from 'react'
import { useDialogFocus } from '../common/useDialogFocus'
import { OUTPUT_LABELS, type OutputName, type ShowState } from '../../../shared/types'
import { dispatch } from '../common/show'
import { QrCode } from './FromPhones'
import { modeValue, parseMode } from './Toolbar'

/*
 * Welcome tour, shown the first time SimPresenter opens (and from Settings → "Show the welcome tour").
 * A few short screens that also do the setup: pick the screens, bring in songs and Bibles, learn the keys,
 * and connect phones. Everything can be changed later; Skip closes it for good.
 */

type Go = (step: number) => void

function Logo(): React.JSX.Element {
  return (
    <svg className="ob-logo" viewBox="0 0 256 256" width="88" height="88" aria-hidden>
      <defs>
        <linearGradient id="ob-bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#3b7bff" />
          <stop offset="1" stopColor="#14275a" />
        </linearGradient>
      </defs>
      <rect x="8" y="8" width="240" height="240" rx="52" fill="url(#ob-bg)" />
      <rect x="44" y="60" width="168" height="110" rx="14" fill="#fff" />
      <rect x="64" y="84" width="104" height="14" rx="7" fill="#2f6bff" />
      <rect x="64" y="108" width="128" height="14" rx="7" fill="#2f6bff" opacity="0.5" />
      <rect x="64" y="132" width="80" height="14" rx="7" fill="#2f6bff" opacity="0.5" />
      <rect x="119" y="170" width="18" height="26" fill="#fff" />
      <rect x="82" y="192" width="92" height="16" rx="8" fill="#fff" />
      <circle cx="200" cy="64" r="24" fill="#e5484d" stroke="#fff" strokeWidth="9" />
    </svg>
  )
}

function Welcome({ go }: { go: Go }): React.JSX.Element {
  return (
    <div className="ob-page ob-center">
      <Logo />
      <h1>Welcome to SimPresenter</h1>
      <p className="ob-by">by IAKTECH</p>
      <p className="ob-lead">Lyrics, scripture, presentations, videos and timers for your services, on every screen in the building and on your livestream.</p>
      <div className="ob-features">
        <span>🎵 Songs</span>
        <span>📖 Bible</span>
        <span>📊 Presentations</span>
        <span>🎬 Media &amp; LED</span>
        <span>⏱ Stage timers</span>
        <span>📡 NDI</span>
        <span>📱 Phones</span>
      </div>
      <p className="hint">A two-minute setup gets you ready for Sunday. You can change everything later.</p>
      <button className="primary ob-big" onClick={() => go(1)}>
        Get started →
      </button>
    </div>
  )
}

function ScreenRow({ state, name, help }: { state: ShowState; name: OutputName; help: string }): React.JSX.Element {
  return (
    <label className="ob-screen">
      <div>
        <b>{OUTPUT_LABELS[name]}</b>
        <span className="hint">{help}</span>
      </div>
      <select value={modeValue(state.outputs[name])} onChange={(e) => dispatch({ type: 'setOutput', output: name, mode: parseMode(e.target.value) })}>
        <option value="off">Off</option>
        <option value="window">Window on this screen</option>
        {state.displays.map((d, i) => (
          <option key={d.id} value={`display:${d.id}`}>
            Screen {i + 1}: {d.label} ({d.width}×{d.height}){d.primary ? ' · this one' : ''}
          </option>
        ))}
      </select>
    </label>
  )
}

function Screens({ state }: { state: ShowState }): React.JSX.Element {
  const others = state.displays.filter((d) => !d.primary).length
  return (
    <div className="ob-page">
      <div className="ob-icon">🖥</div>
      <h2>Where should things show?</h2>
      <p className="ob-lead">
        {state.displays.length > 1
          ? `This computer has ${state.displays.length} screens. Pick the projector or TV for the congregation, and the confidence monitor for the stage.`
          : 'Only one screen is connected now. Plug in the projector or TV and it appears here; until then, outputs open in windows so you can try everything.'}
      </p>
      <div className="ob-screens">
        <ScreenRow state={state} name="audience" help="What the congregation sees: lyrics, scripture, slides, videos." />
        <ScreenRow state={state} name="stage" help="For the preacher and band: current and next slide, clock, timers, notes." />
        <ScreenRow state={state} name="led" help="A video wall or second projector (optional)." />
      </div>
      {others > 0 && (
        <button className="ob-link" onClick={() => window.stage.identifyDisplays()}>
          Show a number on every screen
        </button>
      )}
      <p className="hint">These are also in the top bar, any time. Each one can be sent over NDI too, for vMix or OBS.</p>
    </div>
  )
}

function Content({ notify }: { notify: (m: string) => void }): React.JSX.Element {
  const [songs, setSongs] = useState<number | null>(null)
  useEffect(() => void window.stage.songCount().then(setSongs), [])
  return (
    <div className="ob-page">
      <div className="ob-icon">📚</div>
      <h2>Bring in your songs and Bibles</h2>
      <p className="ob-lead">Do these now, or any time later from the Songs, Bible and Presentations tabs.</p>
      <div className="ob-cards">
        <div className="ob-card">
          <b>🎵 Songs from EasyWorship</b>
          <p>Pick your EasyWorship profile folder to copy in all its songs and hymnals.{songs ? ` You have ${songs} songs now.` : ''}</p>
          <button
            onClick={() =>
              void window.stage.importEasyWorship().then((msg) => {
                if (msg) notify(msg)
                void window.stage.songCount().then(setSongs)
              })
            }
          >
            Import EasyWorship songs…
          </button>
        </div>
        <div className="ob-card">
          <b>📖 Bible translations</b>
          <p>The KJV comes built in. Add others from a Zefania XML or JSON file.</p>
          <button onClick={() => void window.stage.importBible().then((m) => m && notify(m))}>Add a translation…</button>
        </div>
        <div className="ob-card">
          <b>📊 Presentations</b>
          <p>PowerPoint (with speaker notes) or PDF. They wait in the Presentations tab until you show a slide.</p>
          <button onClick={() => void window.stage.importSlides('powerpoint').then((m) => notify(m ?? 'Imported into the Presentations tab.'))}>
            Import PowerPoint / PDF…
          </button>
        </div>
        <div className="ob-card">
          <b>🎬 Pictures and videos</b>
          <p>Backgrounds, announcements and videos for the screens and LED wall. You can also drop files on the Media tab.</p>
          <button onClick={() => void window.stage.importMedia(['image', 'video'])}>Add images / videos…</button>
        </div>
      </div>
    </div>
  )
}

const KEYS: [string, string][] = [
  ['→  Space  Page Down', 'Next slide (presentation clickers too)'],
  ['←  Page Up', 'Previous slide'],
  ['Esc', 'Black the screen (press again to bring it back)'],
  ['F1', 'Clear the text, keep the background'],
  ['F2', 'Clear the background'],
  ['F3', 'Clear everything'],
  ['Ctrl+S  Ctrl+O', 'Save / open a service file']
]

function Running(): React.JSX.Element {
  return (
    <div className="ob-page">
      <div className="ob-icon">▶</div>
      <h2>Running a service</h2>
      <p className="ob-lead">
        Build the service on the left: songs, scripture, text, presentations. Click any slide to put it on screen, then move through with the keyboard or a
        clicker.
      </p>
      <div className="ob-two">
        <table className="ob-keys">
          <tbody>
            {KEYS.map(([k, what]) => (
              <tr key={k}>
                <td>
                  {k.split('  ').map((x) => (
                    <kbd key={x}>{x}</kbd>
                  ))}
                </td>
                <td>{what}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <ul className="ob-tips">
          <li>
            <b>Bible tab:</b> type a reference like <i>jn 3 16</i> and press Enter. Turn on <b>🎙 Listen</b> to catch verses as the preacher reads them.
          </li>
          <li>
            <b>Songs tab:</b> type a hymn number like <i>PH 12</i> or words from the song.
          </li>
          <li>
            <b>🎤 Presenter view</b> on any item shows the current and next slide, speaker notes and a running time.
          </li>
          <li>
            <b>Right panel:</b> backgrounds, stage messages and countdown timers.
          </li>
        </ul>
      </div>
    </div>
  )
}

function Phones({ state }: { state: ShowState }): React.JSX.Element {
  const { lan } = state
  const running = lan.enabled && state.lanStatus === 'running'
  const base = state.lanUrls[0]
  return (
    <div className="ob-page">
      <div className="ob-icon">📱</div>
      <h2>Phones and tablets</h2>
      <p className="ob-lead">
        Over the church Wi-Fi, a phone can be a remote control, a tablet can be a stage display, and anyone with the PIN can send photos, videos and
        presentations straight into SimPresenter.
      </p>
      {!lan.enabled ? (
        <button className="primary" onClick={() => dispatch({ type: 'lanSettings', patch: { enabled: true } })}>
          Turn on phone access
        </button>
      ) : running && base ? (
        <div className="ob-phone">
          <QrCode text={`${base}/remote`} size={150} />
          <div>
            <div>
              Scan to open the remote, or go to <code>{base}</code>
            </div>
            <div className="ob-pin">
              PIN <b className="pin">{lan.pin}</b>
            </div>
            <p className="hint">
              Sending files: <code>{base}/upload</code> (also in Media / LED → From phones). If Windows asks about the firewall, allow private networks.
            </p>
            <button className="ob-link" onClick={() => dispatch({ type: 'lanSettings', patch: { enabled: false } })}>
              Turn phone access off
            </button>
          </div>
        </div>
      ) : (
        <p className="warn-text">{lan.enabled && !base && running ? 'This computer isn’t on a network yet.' : state.lanStatus || 'Starting…'}</p>
      )}
      <p className="hint">You can skip this; it’s in Settings → Network whenever you need it.</p>
    </div>
  )
}

function Done({ finish }: { finish: () => void }): React.JSX.Element {
  return (
    <div className="ob-page ob-center">
      <div className="ob-icon big">✓</div>
      <h1>You’re ready</h1>
      <p className="ob-lead">
        Start with <b>+ Add</b> in the service list, the <b>Songs</b> or <b>Bible</b> tab, and click a slide to show it.
      </p>
      <p className="hint">This tour is in Settings → “Show the welcome tour” if you want it again.</p>
      <button className="primary ob-big" onClick={finish}>
        Start using SimPresenter
      </button>
    </div>
  )
}

const STEPS = ['Welcome', 'Screens', 'Songs & Bibles', 'Running', 'Phones', 'Done']

export function Onboarding({ state }: { state: ShowState }): React.JSX.Element {
  const [step, setStep] = useState(0)
  // Results of the import buttons (the app's own notices sit under the tour).
  const [msg, setMsg] = useState('')
  const box = useRef<HTMLDivElement>(null)
  useDialogFocus(box)
  useEffect(() => setMsg(''), [step])
  const finish = (): void => dispatch({ type: 'onboarded', done: true })
  const last = STEPS.length - 1

  // While the tour is open its keys win (otherwise ← → would move live slides): → next, ← back, Esc skip.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const typing = e.target instanceof HTMLElement && ['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)
      if (typing) return
      if (e.key === 'ArrowRight' || e.key === 'PageDown') setStep((s) => Math.min(last, s + 1))
      else if (e.key === 'ArrowLeft' || e.key === 'PageUp') setStep((s) => Math.max(0, s - 1))
      else if (e.key === 'Escape') finish()
      else if (e.key === ' ' && e.target instanceof HTMLButtonElement) {
        // Let Space press the focused button, but keep it from moving the live slides.
        e.stopPropagation()
        return
      } else if (!(e.key === ' ' || /^F\d$/.test(e.key) || e.key === 'ArrowUp' || e.key === 'ArrowDown')) return
      e.stopPropagation()
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="onboarding">
      <div className="ob-box" ref={box} role="dialog" aria-modal="true" aria-label="Welcome to SimPresenter" tabIndex={-1}>
        <div className="ob-top">
          <ol className="ob-steps">
            {STEPS.map((s, i) => (
              <li key={s} className={i === step ? 'on' : i < step ? 'done' : ''}>
                <button onClick={() => setStep(i)}>{s}</button>
              </li>
            ))}
          </ol>
          <button className="ob-skip" onClick={finish} title="Close the tour (Settings → Show the welcome tour brings it back)">
            Skip
          </button>
        </div>

        <div className="ob-body">
          {step === 0 && <Welcome go={setStep} />}
          {step === 1 && <Screens state={state} />}
          {step === 2 && <Content notify={setMsg} />}
          {step === 3 && <Running />}
          {step === 4 && <Phones state={state} />}
          {step === 5 && <Done finish={finish} />}
        </div>

        {msg && <div className="ob-msg">{msg}</div>}
        {step > 0 && step < last && (
          <div className="ob-nav">
            <button onClick={() => setStep(step - 1)}>← Back</button>
            <span className="muted">
              {step} of {last - 1}
            </span>
            <button className="primary" onClick={() => setStep(step + 1)}>
              Next →
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
