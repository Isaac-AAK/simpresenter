// The shim must run first: it defines window.stage, which the other modules use on load.
import './lanShim'
import { createRoot } from 'react-dom/client'
import '../common/output.css'
import './lan.css'
import { OutputApp } from '../outputs/OutputApp'
import { RemoteApp } from './RemoteApp'
import { UploadApp } from './UploadApp'

const view = location.pathname.replace(/\/+$/, '').split('/').pop() || ''
const root = createRoot(document.getElementById('root')!)

if (view === 'stage' || view === 'audience' || view === 'lower') {
  document.documentElement.classList.add('output-window')
  // The lower third is always see-through, ready to drop into OBS as a browser source.
  if (view === 'lower') document.documentElement.classList.add('alpha')
  root.render(<OutputApp kind={view} />)
} else if (view === 'remote') {
  root.render(<RemoteApp />)
} else if (view === 'upload') {
  root.render(<UploadApp />)
} else {
  root.render(
    <div className="remote">
      <h1>SimPresenter</h1>
      <a className="big-link" href="/stage">Stage display</a>
      <a className="big-link" href="/remote">Remote control</a>
      <a className="big-link" href="/upload">Send photos, videos and files</a>
      <a className="big-link" href="/audience">Audience output</a>
      <a className="big-link" href="/lower">Lower third (transparent)</a>
      <p className="hint">For OBS, add a Browser source with /audience?alpha=1 for a transparent background.</p>
    </div>
  )
}
