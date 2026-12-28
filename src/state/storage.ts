import { useEffect, useRef } from 'react'

export function readJSON(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null')
  } catch {
    return null
  }
}

export function writeSetting(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
    return true
  } catch {
    return false
  }
}

// A fallback from a failed read must never replace the saved value on mount.
export function useSaveOnChange(key: string, value: string) {
  const previous = useRef(value)
  useEffect(() => {
    if (value !== previous.current && writeSetting(key, value)) previous.current = value
  }, [key, value])
}
