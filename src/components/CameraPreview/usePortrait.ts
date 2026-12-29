import { useSyncExternalStore } from 'react'

const portrait = window.matchMedia('(orientation: portrait) and (max-width: 599px) and (min-height: 520px)')
function subscribe(notify: () => void) {
  portrait.addEventListener('change', notify)
  return () => portrait.removeEventListener('change', notify)
}

export function usePortrait() {
  return useSyncExternalStore(subscribe, () => portrait.matches)
}
