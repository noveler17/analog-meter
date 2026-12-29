import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { useLocale } from '../../i18n/context'
import { useAppState } from '../../state/context'
import { presetLabel, sameRange } from '../../state/presets'
import { SettingsModal, type InlineSetup } from '../ComboPairs/SettingsModal'
import styles from './CameraTabs.module.css'

const tabs = ['settings', 'meterTab', 'log'] as const
export type MeterTab = typeof tabs[number]

interface Props {
  tab: MeterTab
  latestId?: number
  pending?: boolean
  keepMeter?: boolean
  setupRequest?: number
  error?: string
  cancelSettings?: () => void
  select: (tab: MeterTab) => void
  meterTab: ReactNode
  settings: ReactNode
  log: ReactNode
}

export function MeterTabs(props: Props) {
  const { t } = useLocale()
  // A preset dialog keeps the rest of the app inert until it unmounts.
  // The camera uses settings as a placeholder while waiting for its first frame.
  const visibleTab = props.pending ? undefined : props.tab
  const previous = useRef(visibleTab)
  useLayoutEffect(() => {
    if (previous.current === 'settings' && visibleTab === 'meterTab') {
      document.getElementById('tab-meterTab')?.focus({ preventScroll: true })
    }
    previous.current = visibleTab
  }, [visibleTab])
  const history = useRef<HTMLElement>(null)
  const logPosition = useRef(0)
  useLayoutEffect(() => {
    logPosition.current = 0
  }, [props.latestId])
  useLayoutEffect(() => {
    if (props.tab === 'log') history.current?.scrollTo(0, logPosition.current)
  }, [props.tab])
  const settings = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    if (settings.current) settings.current.scrollTop = 0
  }, [props.error, props.setupRequest])
  return (
    <main className={styles.panel} onKeyDown={event => {
      if (event.key === 'Escape' && props.tab === 'settings' && event.target instanceof Element && !event.target.closest('dialog')) {
        props.cancelSettings?.()
      }
    }}>
      {props.pending && <p className={styles.pending}>{t.liveWaiting}</p>}
      {!props.pending && <div role="tablist" aria-label={t.tools} className={styles.tabs}>
        {tabs.map((id, i) => (
          <button key={id} id={'tab-' + id} role="tab" aria-selected={id === props.tab}
            aria-label={id === 'log' ? t.log : undefined}
            aria-controls={'panel-' + id} tabIndex={id === props.tab ? 0 : -1}
            onClick={() => {
              if (id === 'settings' && props.tab === id) settings.current?.scrollTo(0, 0)
              props.select(id)
            }}
            onKeyDown={event => {
              const index = { ArrowLeft: i + 2, ArrowRight: i + 1, Home: 0, End: 2 }[event.key]
              if (index === undefined) return
              event.preventDefault()
              props.select(tabs[index % tabs.length])
            }}>
            {t[id]}
          </button>
        ))}
      </div>}
      {tabs.map(id => (
        <section key={id} id={'panel-' + id} role="tabpanel" aria-labelledby={'tab-' + id}
          ref={id === 'settings' ? settings : id === 'log' ? history : undefined}
          onScroll={id === 'log' ? event => {
            if (!event.currentTarget.hidden) logPosition.current = event.currentTarget.scrollTop
          } : undefined}
          hidden={props.pending || props.tab !== id}
          className={styles[id]}>
          {/* Keep drafts mounted. Recreate the results list when it has a measurable width. */}
          {(id === 'settings' || (!props.pending && id === props.tab) ||
            (id === 'meterTab' && props.keepMeter)) && props[id]}
        </section>
      ))}
    </main>
  )
}

export function MeterSettings({ clearSelection, close, inline }: { clearSelection: () => void; close: () => void; inline: InlineSetup }) {
  const state = useAppState()
  const { t } = useLocale()
  const { priorityF, prioritySS, theme } = state
  const preset = state.presets.find(p => p.id === state.activePresetId)
  return (
    <SettingsModal inline={inline} theme={theme} priorityF={priorityF} prioritySS={prioritySS}
      activePresetName={presetLabel(preset, state, t.edited)}
      onThemeChange={state.setTheme} onClose={close}
      onLoad={id => {
        clearSelection()
        state.loadPreset(id)
      }}
      onApply={(f, ss, gear) => {
        if (!sameRange(f, priorityF) || !sameRange(ss, prioritySS)) clearSelection()
        state.setPriority(f, ss, gear)
      }}
    />
  )
}
