import { useEffect, useState } from 'react'
import { NDI_NAMES, OUTPUT_LABELS, OUTPUT_NAMES, type DataStats, type ShowState } from '../../../shared/types'
import { dispatch } from '../common/show'
import { LowerThirdPanel } from './LowerThirdPanel'

function Network({ state }: { state: ShowState }): React.JSX.Element {
  const { lan } = state
  const [port, setPort] = useState(String(lan.port))
  const running = state.lanStatus === 'running'
  return (
    <section className="settings-card">
      <h2>Network: browser stage display & phone remote</h2>
      <label className="check-row">
        <input type="checkbox" checked={lan.enabled} onChange={(e) => dispatch({ type: 'lanSettings', patch: { enabled: e.target.checked } })} />
        Allow other devices on this network to connect
      </label>
      <div className="row settings-row">
        <label className="inline">
          Port
          <input
            className="px-input"
            value={port}
            onChange={(e) => setPort(e.target.value.replace(/\D/g, ''))}
            onBlur={() => dispatch({ type: 'lanSettings', patch: { port: Number(port) || lan.port } })}
          />
        </label>
        <label className="inline">
          Remote PIN <b className="pin">{lan.pin}</b>
        </label>
        <button onClick={() => dispatch({ type: 'lanSettings', patch: { pin: 'new' } })}>New PIN</button>
      </div>
      {lan.enabled && !running && state.lanStatus && <p className="warn-text">{state.lanStatus}</p>}
      {running && (
        <div className="urls">
          {state.lanUrls.length === 0 && <p className="warn-text">No network connection found.</p>}
          {state.lanUrls.map((u) => (
            <div key={u} className="url-row">
              <code>{u}/stage</code> stage display · <code>{u}/remote</code> phone remote · <code>{u}/upload</code> send files from phones ·{' '}
              <code>{u}/audience?alpha=1</code> OBS overlay
            </div>
          ))}
          <p className="hint">
            Viewing needs no PIN; controlling from the remote needs the PIN. If devices can't connect, allow SimPresenter through the Windows firewall
            (Windows asks the first time).
          </p>
        </div>
      )}
    </section>
  )
}

function Ndi({ state }: { state: ShowState }): React.JSX.Element {
  const ready = state.ndiStatus === 'ready'
  return (
    <section className="settings-card">
      <h2>NDI</h2>
      <p className={ready ? 'hint' : 'warn-text'}>{ready ? 'NDI is ready.' : state.ndiStatus || 'Starting NDI…'}</p>
      <h3>Send outputs as NDI sources</h3>
      {OUTPUT_NAMES.map((name) => (
        <label key={name} className="check-row">
          <input
            type="checkbox"
            disabled={!ready}
            checked={state.ndi.send[name]}
            onChange={(e) => dispatch({ type: 'ndiSettings', patch: { send: { ...state.ndi.send, [name]: e.target.checked } } })}
          />
          {OUTPUT_LABELS[name]} <span className="muted">→ “{NDI_NAMES[name]}”{name === 'lower' ? ' (always transparent)' : ''}</span>
        </label>
      ))}
      <h3>Audience NDI</h3>
      <label className="check-row">
        <input type="radio" name="audience-ndi" checked={!state.ndi.audienceKey} onChange={() => dispatch({ type: 'ndiSettings', patch: { audienceKey: false } })} />
        With its background (colour, gradient, picture, video…), exactly like the screen
      </label>
      <label className="check-row">
        <input type="radio" name="audience-ndi" checked={state.ndi.audienceKey} onChange={() => dispatch({ type: 'ndiSettings', patch: { audienceKey: true } })} />
        Text only on a transparent picture (key + fill in vMix / OBS)
      </label>
      <h3>NDI sources on the network</h3>
      <div className="row">
        <span className="muted">{state.ndiSources.length ? state.ndiSources.join(' · ') : 'None found yet.'}</span>
        <div className="spacer" />
        <button onClick={() => window.stage.refreshNdiSources()}>Refresh</button>
      </div>
      <p className="hint">Use an NDI source as the audience background under Background → NDI in the right panel.</p>
    </section>
  )
}

function Looks({ state }: { state: ShowState }): React.JSX.Element {
  const [name, setName] = useState('')
  return (
    <section className="settings-card">
      <h2>Text looks</h2>
      <p className="hint">A look saves the whole text style (font, size, colour, position, transition). Apply one from the right panel.</p>
      <div className="row">
        <input value={name} placeholder="Name for the current style" onChange={(e) => setName(e.target.value)} />
        <button
          className="primary"
          disabled={!name.trim()}
          onClick={() => {
            dispatch({ type: 'saveThemePreset', name })
            setName('')
          }}
        >
          Save current style
        </button>
      </div>
      <ul className="look-list">
        {state.themePresets.map((p) => (
          <li key={p.id}>
            <span>{p.name}</span>
            <button onClick={() => dispatch({ type: 'applyThemePreset', id: p.id })}>Apply</button>
            <button onClick={() => confirm(`Delete look “${p.name}”?`) && dispatch({ type: 'deleteThemePreset', id: p.id })}>✕</button>
          </li>
        ))}
      </ul>
    </section>
  )
}

function DataCard(): React.JSX.Element {
  const [stats, setStats] = useState<DataStats | null>(null)
  const [message, setMessage] = useState('')
  const refresh = (): void => void window.stage.dataStats().then(setStats)
  useEffect(refresh, [])
  const mb = (n: number): string => `${(n / 1024 / 1024).toFixed(1)} MB`
  return (
    <section className="settings-card">
      <h2>Data</h2>
      <p className="hint">
        Everything is saved in one SQLite database as you work: the service, library, settings, songs and Bibles. Service files (.stageservice)
        are still there for sharing a service; errors go to <code>errors.log</code> next to the database.
      </p>
      {stats && (
        <div className="data-stats">
          <div>
            <b>{stats.songs.toLocaleString()}</b> songs
          </div>
          {stats.translations.map((t) => (
            <div key={t.id}>
              <b>{t.id}</b> {t.verses.toLocaleString()} verses
            </div>
          ))}
          <div className="muted">{mb(stats.sizeBytes)}</div>
        </div>
      )}
      {stats && <code className="data-path">{stats.path}</code>}
      <div className="row">
        <button
          className="primary"
          onClick={() =>
            void window.stage.backupData().then((m) => {
              if (m) setMessage(m)
            })
          }
        >
          Back up database…
        </button>
        <button onClick={() => window.stage.showDataFolder()}>Show data folder</button>
        <button onClick={refresh}>Refresh</button>
      </div>
      {message && <p className="hint">{message}</p>}
      <p className="hint">To restore, close SimPresenter and copy a backup over stage-app.db (keep the old one somewhere safe first).</p>
    </section>
  )
}

function About(): React.JSX.Element {
  return (
    <section className="settings-card about-card">
      <h2>About</h2>
      <p>
        <b>SimPresenter</b> version {__APP_VERSION__}
      </p>
      <p>© 2026 IAKTECH. All rights reserved.</p>
      <p className="hint">
        Keys: → ↓ Space Page Down next slide · ← ↑ Page Up previous · F1 clear text · F2 clear background · F3 clear all · Esc black · Ctrl+S
        save service · Ctrl+O open service. In the Songs and Bible tabs, just start typing to search.
      </p>
      <button onClick={() => dispatch({ type: 'onboarded', done: false })}>Show the welcome tour</button>
    </section>
  )
}

export function SettingsPanel({ state }: { state: ShowState }): React.JSX.Element {
  return (
    <div className="settings-panel">
      <LowerThirdPanel state={state} />
      <Network state={state} />
      <Ndi state={state} />
      <Looks state={state} />
      <DataCard />
      <About />
    </div>
  )
}
