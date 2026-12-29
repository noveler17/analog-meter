import { useSyncExternalStore } from 'react'

const portrait = window.matchMedia('(orientation: portrait) and (max-width: 599px) and (min-height: 520px)')
const split = window.matchMedia('(min-width: 600px) and (min-height: 520px) and (min-aspect-ratio: 3/4) and (max-aspect-ratio: 3/2)')

function subscribe(notify: () => void) {
  portrait.addEventListener('change', notify)
  split.addEventListener('change', notify)
  return () => {
    portrait.removeEventListener('change', notify)
    split.removeEventListener('change', notify)
  }
}

function layout() {
  return split.matches ? 'split' : portrait.matches ? 'portrait' : 'standard'
}

export function useCameraLayout() {
  return useSyncExternalStore(subscribe, layout)
}
