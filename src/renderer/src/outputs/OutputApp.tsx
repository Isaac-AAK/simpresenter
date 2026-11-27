import type { OutputName } from '../../../shared/types'
import { ErrorBoundary } from '../common/ErrorBoundary'
import { useShow } from '../common/show'
import { OutputFrame } from '../common/OutputFrame'
import { AudienceView } from './AudienceView'
import { LedView } from './LedView'
import { LowerThirdView } from './LowerThirdView'
import { StageView } from './StageView'

// ?alpha=1: transparent background (NDI key+fill, OBS browser source).
const alpha = new URLSearchParams(location.search).get('alpha') === '1'
if (alpha) document.documentElement.classList.add('alpha')

/** Root of an output window: just renders the shared state, no controls. */
export function OutputApp({ kind }: { kind: OutputName }): React.JSX.Element | null {
  const state = useShow()
  if (!state) return null
  let content: React.JSX.Element
  switch (kind) {
    case 'led':
      content = (
        <OutputFrame width={state.led.width} height={state.led.height}>
          <LedView state={state} />
        </OutputFrame>
      )
      break
    case 'lower':
      content = (
        <OutputFrame>
          <LowerThirdView state={state} />
        </OutputFrame>
      )
      break
    default:
      content = <OutputFrame>{kind === 'audience' ? <AudienceView state={state} alpha={alpha} /> : <StageView state={state} />}</OutputFrame>
  }
  // If something breaks, show black and try again a second later rather than an error on the big screen.
  return (
    <ErrorBoundary fallback={() => null} autoRetryMs={1000}>
      {content}
    </ErrorBoundary>
  )
}
