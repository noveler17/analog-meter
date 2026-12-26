import { useLocale } from '../i18n/context'
import { useLayoutEffect, useRef, type ReactNode } from 'react'
import styles from './Modal.module.css'

interface ModalProps {
  title: string
  onClose: () => void
  children: ReactNode
  initialFocus?: 'close' | 'field'
}

export function Modal({ title, onClose, children, initialFocus = 'field' }: ModalProps) {
  const { t } = useLocale()
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    if (initialFocus === 'field') {
      const input = dialog.querySelector<HTMLInputElement>('input[type=text], input[type=number]')
      input?.focus()
      input?.select()
    }
    return () => dialog.close()
  }, [initialFocus])

  return (
    <dialog
      ref={ref}
      className={styles.modal}
      aria-label={title}
      onCancel={event => {
        event.preventDefault()
        onClose()
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className={styles.modalCard}>
        <header className={styles.modalHeader}>
          <h2 className={styles.modalTitle}>{title}</h2>
          <button type="button" className={styles.modalClose} onClick={onClose} aria-label={t.close}>✕</button>
        </header>
        {children}
      </div>
    </dialog>
  )
}
