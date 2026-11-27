import { create } from 'zustand'
import type { Action, ShowState, StageApi } from '../../../shared/types'

declare global {
  interface Window {
    stage: StageApi
  }
}

const useShowStore = create<{ state: ShowState | null }>(() => ({ state: null }))

// Subscribe first so an update can't be lost while the initial fetch is in flight.
window.stage.onState((state) => useShowStore.setState({ state }))
// Retry until the first state arrives (e.g. if the main process is still starting up).
function fetchInitial(attempt = 0): void {
  window.stage
    .getState()
    .then((state) => {
      if (!useShowStore.getState().state) useShowStore.setState({ state })
    })
    .catch(() => {
      if (!useShowStore.getState().state) setTimeout(() => fetchInitial(attempt + 1), Math.min(2000, 200 * (attempt + 1)))
    })
}
fetchInitial()

/** The current show state, mirrored from the main process. Null until the first sync. */
export const useShow = (): ShowState | null => useShowStore((s) => s.state)

export const dispatch = (action: Action): void => window.stage.dispatch(action)
