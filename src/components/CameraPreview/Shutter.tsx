import { useCallback, useEffect, useRef, type ReactNode } from 'react'
import { useLocale } from '../../i18n/context'
import styles from './CameraPreview.module.css'

interface Props {
  children: ReactNode
  disabled: boolean
  measure: () => void
  hold: () => void
  release: () => void
}

export function Shutter({ children, disabled, measure, hold, release }: Props) {
  const { t } = useLocale()
  const timer = useRef<number>()
  const pressed = useRef(false)
  const ignoreClick = useRef(false)
  const start = useRef<typeof hold | undefined>(hold)
  start.current = disabled ? undefined : hold

  const finish = useCallback(() => {
    window.clearTimeout(timer.current)
    if (pressed.current) release()
    pressed.current = false
  }, [release])

  useEffect(() => {
    window.addEventListener('blur', finish)
    document.addEventListener('visibilitychange', finish)
    return () => {
      window.removeEventListener('blur', finish)
      document.removeEventListener('visibilitychange', finish)
      finish()
    }
  }, [finish])

  return (
    <button data-shutter className={styles.shutter} title={t.longPress} aria-disabled={disabled}
      onContextMenu={event => event.preventDefault()}
      onPointerDown={event => {
        if (!event.isPrimary || event.button !== 0 || disabled) return
        event.currentTarget.setPointerCapture(event.pointerId)
        ignoreClick.current = false
        timer.current = window.setTimeout(() => {
          ignoreClick.current = true
          if (!start.current) return
          pressed.current = true
          start.current()
        }, 450)
      }}
      onPointerUp={event => { if (event.isPrimary) finish() }}
      onPointerCancel={finish}
      onLostPointerCapture={finish}
      onClick={event => {
        if (!disabled && (event.detail === 0 || !ignoreClick.current)) measure()
      }}>
      {children}
    </button>
  )
}
