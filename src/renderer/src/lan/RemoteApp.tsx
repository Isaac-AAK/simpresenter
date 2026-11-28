import { useState } from 'react'
import { currentSlide, slideAfter, slidesOf } from '../../../shared/slides'
import { formatTimer, timerStatus, timerValue } from '../../../shared/timers'
import { dispatch, useShow } from '../common/show'
import { useNow } from '../common/useNow'
import { getPin, setPin } from './lanShim'

export function PinScreen({ onDone, title = 'SimPresenter remote' }: { onDone: () => void; title?: string }): React.JSX.Element {
  const [pin, setDraft] = useState('')
  const [error, setError] = useState('')
  const check = async (): Promise<void> => {
    const r = await fetch('/api/pin', { headers: { 'X-Pin': pin } }).then((x) => x.json() as Promise<{ ok: boolean }>)
    if (r.ok) {
      setPin(pin)
      onDone()
    } else setError('Wrong PIN. It is shown in SimPresenter under Settings → Network.')
  }
  return (
    <div className="remote pin">
      <h1>{title}</h1>
      <p>Enter the PIN shown in SimPresenter (Settings → Network).</p>
      <input inputMode="numeric" autoFocus value={pin} onChange={(e) => setDraft(e.target.value.replace(/\D/g, ''))} onKeyDown={(e) => e.key === 'Enter' && void check()} />
      <button className="big primary" onClick={() => void check()}>
        Connect
      </button>
      {error && <p className="err">{error}</p>}
    </div>
  )
}

/** Phone remote: next/previous, jump to items, black/clear, timers and stage message. */
export function RemoteApp(): React.JSX.Element {
  const state = useShow()
  const now = useNow(250)
  const [authed, setAuthed] = useState(() => getPin() !== '')
  const [msg, setMsg] = useState('')
  const [openItem, setOpenItem] = useState<string | null>(null)

  if (!authed) return <PinScreen onDone={() => setAuthed(true)} />
  if (!state) return <div className="remote">Connecting…</div>

  const cur = currentSlide(state)
  const next = slideAfter(state, cur)
  const timer = state.timers.find((t) => t.id === state.stageTimerId)

  return (
    <div className="remote">
      <header>
        <span>SimPresenter</span>
        <a className="link" href="/upload">
          Send files
        </a>
        <button
          className="link"
          onClick={() => {
            setPin('')
            setAuthed(false)
          }}
        >
          Change PIN
        </button>
      </header>

      <section className="now">
        <div className="label">{cur ? `${cur.item.title}${cur.slide.label ? ' · ' + cur.slide.label : ''}` : 'Nothing live'}</div>
        <div className="current">{cur ? cur.slide.text || '(picture)' : '—'}</div>
        <div className="label">Next</div>
        <div className="next">{next ? next.slide.text || '(picture)' : '—'}</div>
      </section>

      <div className="nav">
        <button className="big" onClick={() => dispatch({ type: 'prev' })}>
          ◀ Prev
        </button>
        <button className="big primary" onClick={() => dispatch({ type: 'next' })}>
          Next ▶
        </button>
      </div>

      <div className="row3">
        <button onClick={() => dispatch({ type: 'clearText' })}>Clear text</button>
        <button onClick={() => dispatch({ type: 'clearAll' })}>Clear all</button>
        <button className={state.black ? 'danger' : ''} onClick={() => dispatch({ type: 'toggleBlack' })}>
          {state.black ? 'Unblack' : 'Black'}
        </button>
      </div>

      {timer && (
        <section className="timer">
          <div className="label">{timer.name}</div>
          <div className={`tval ${timerStatus(timer, timerValue(timer, now))}`}>{formatTimer(timer, timerValue(timer, now))}</div>
          {timer.kind !== 'toTime' && (
            <div className="row3">
              <button onClick={() => dispatch({ type: timer.running ? 'pauseTimer' : 'startTimer', id: timer.id })}>{timer.running ? 'Pause' : 'Start'}</button>
              <button onClick={() => dispatch({ type: 'adjustTimer', id: timer.id, deltaMs: -60_000 })}>−1 min</button>
              <button onClick={() => dispatch({ type: 'adjustTimer', id: timer.id, deltaMs: 60_000 })}>+1 min</button>
            </div>
          )}
        </section>
      )}

      <section>
        <div className="label">Stage message</div>
        <div className="row">
          <input value={msg} placeholder="Wrap up {timer}" onChange={(e) => setMsg(e.target.value)} />
          <button onClick={() => msg.trim() && dispatch({ type: 'setStageMessage', message: msg.trim() })}>Show</button>
          <button onClick={() => dispatch({ type: 'setStageMessage', message: '' })}>Hide</button>
        </div>
      </section>

      <section>
        <div className="label">Service</div>
        {state.items.map((item) => {
          const slides = slidesOf(item)
          const open = openItem === item.id || state.live.itemId === item.id
          return (
            <div key={item.id} className={`ritem ${state.live.itemId === item.id ? 'live' : ''}`}>
              <button className="ititle" onClick={() => setOpenItem(open && openItem === item.id ? null : item.id)}>
                {item.title}
              </button>
              {open && (
                <div className="rslides">
                  {slides.map((s, i) => (
                    <button
                      key={i}
                      className={state.live.itemId === item.id && state.live.slideIndex === i ? 'live' : ''}
                      onClick={() => dispatch({ type: 'goLive', itemId: item.id, slideIndex: i })}
                    >
                      {s.label ? <b>{s.label} </b> : null}
                      {s.text ? s.text.split('\n')[0] : `Slide ${i + 1}`}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )
        })}
      </section>
    </div>
  )
}
