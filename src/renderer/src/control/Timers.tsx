import { useEffect, useState } from 'react'
import type { Action, ShowState, Timer } from '../../../shared/types'
import { formatSeconds, formatTimer, parseDuration, timerStatus, timerValue } from '../../../shared/timers'
import { dispatch } from '../common/show'
import { useNow } from '../common/useNow'

/** Text box for a duration like 30:00 that only commits valid values (on Enter or leaving the box). */
function DurationInput({ timer }: { timer: Timer }): React.JSX.Element {
  const shown = formatSeconds(Math.round(timer.durationMs / 1000))
  const [draft, setDraft] = useState(shown)
  useEffect(() => setDraft(shown), [shown])
  const commit = (): void => {
    const ms = parseDuration(draft)
    if (ms !== null && ms > 0 && ms !== timer.durationMs) dispatch({ type: 'updateTimer', id: timer.id, patch: { durationMs: ms } })
    else setDraft(shown)
  }
  return (
    <input
      className="duration"
      value={draft}
      title="Length, e.g. 30 or 30:00 or 1:15:00"
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
    />
  )
}

function TimerRow({ timer, onStage, full, now }: { timer: Timer; onStage: boolean; full: boolean; now: number }): React.JSX.Element {
  const value = timerValue(timer, now)
  const status = timerStatus(timer, value)
  const id = timer.id
  const update = (patch: Extract<Action, { type: 'updateTimer' }>['patch']): void => dispatch({ type: 'updateTimer', id, patch })
  const [name, setName] = useState(timer.name)
  useEffect(() => setName(timer.name), [timer.name])

  return (
    <div className={`timer-row ${onStage ? 'on-stage' : ''}`}>
      <div className="timer-head">
        <input
          className="timer-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => name.trim() && name !== timer.name ? update({ name: name.trim() }) : setName(timer.name)}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
        />
        <button
          className={onStage ? 'primary' : ''}
          title="Show this timer big on the stage display"
          onClick={() => dispatch({ type: 'setStageTimer', id: onStage ? null : id })}
        >
          {onStage ? 'On stage' : 'Show on stage'}
        </button>
        {onStage && (
          <button
            className={full ? 'primary' : ''}
            title="Make this timer fill the whole stage screen (click again to go back to the layout)"
            onClick={() => dispatch({ type: 'setStageTimerFull', full: !full })}
          >
            {full ? '⛶ Full screen on' : '⛶ Full screen'}
          </button>
        )}
        <button title="Delete timer" onClick={() => confirm(`Delete timer "${timer.name}"?`) && dispatch({ type: 'deleteTimer', id })}>
          ✕
        </button>
      </div>

      <div className="timer-config">
        <select value={timer.kind} onChange={(e) => update({ kind: e.target.value as Timer['kind'] })}>
          <option value="countdown">Countdown</option>
          <option value="toTime">Countdown to time</option>
          <option value="elapsed">Count up</option>
        </select>
        {timer.kind === 'countdown' && <DurationInput timer={timer} />}
        {timer.kind === 'toTime' && (
          <input type="time" value={timer.targetTime} onChange={(e) => e.target.value && update({ targetTime: e.target.value })} />
        )}
        {timer.kind !== 'elapsed' && (
          <label className="inline" title="Turn yellow this many minutes before zero">
            warn
            <input
              type="number"
              min={0}
              max={60}
              value={Math.round(timer.warnSec / 60)}
              onChange={(e) => update({ warnSec: Math.max(0, Number(e.target.value)) * 60 })}
            />
            min
          </label>
        )}
      </div>

      <div className="timer-main">
        <div className={`timer-value ${status}`}>{formatTimer(timer, value)}</div>
        {timer.kind !== 'toTime' && (
          <div className="timer-buttons">
            {timer.running ? (
              <button className="on" onClick={() => dispatch({ type: 'pauseTimer', id })}>
                Pause
              </button>
            ) : (
              <button className="primary" onClick={() => dispatch({ type: 'startTimer', id })}>
                Start
              </button>
            )}
            <button onClick={() => dispatch({ type: 'resetTimer', id })}>Reset</button>
            <button title="Take a minute off" onClick={() => dispatch({ type: 'adjustTimer', id, deltaMs: -60_000 })}>
              −1m
            </button>
            <button title="Add a minute" onClick={() => dispatch({ type: 'adjustTimer', id, deltaMs: 60_000 })}>
              +1m
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

export function Timers({ state }: { state: ShowState }): React.JSX.Element {
  const now = useNow(200)
  return (
    <section className="block">
      <div className="block-head">
        <h3>Timers</h3>
        <button onClick={() => dispatch({ type: 'addTimer' })}>+ Timer</button>
      </div>
      {state.timers.map((t) => (
        <TimerRow key={t.id} timer={t} onStage={state.stageTimerId === t.id} full={state.stageTimerFull} now={now} />
      ))}
    </section>
  )
}
