import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { formatRelativeLight } from '../../lib/exposure-engine'
import type { Capture } from '../../i18n/log'
import { useLocale } from '../../i18n/context'
import { useAppState } from '../../state/context'
import { presetLabel, sameRange } from '../../state/presets'
import { SettingsModal, type InlineSetup } from '../ComboPairs/SettingsModal'
import styles from './CameraTabs.module.css'

const tabs = ['settings', 'meterTab', 'log'] as const
export type MeterTab = typeof tabs[number]

interface Props {
  tab: MeterTab
  latest?: Capture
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
  const { latest } = props
  // A preset dialog keeps the rest of the app inert until it unmounts.
  const previous = useRef(props.tab)
  useLayoutEffect(() => {
    if (previous.current === 'settings' && props.tab === 'meterTab') {
      document.getElementById('tab-meterTab')?.focus({ preventScroll: true })
    }
    previous.current = props.tab
  }, [props.tab])
  const history = useRef<HTMLElement>(null)
  const logPosition = useRef(0)
  useLayoutEffect(() => {
    logPosition.current = 0
  }, [latest?.id])
  useLayoutEffect(() => {
    if (props.tab === 'log') history.current?.scrollTo(0, logPosition.current)
  }, [props.tab])
  const settings = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    settings.current?.scrollTo(0, 0)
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
            aria-describedby={id === 'log' && latest ? 'latest-reading' : undefined}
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
            {id === 'log' && latest && <small id="latest-reading">
              {latest.ev === null ? formatRelativeLight(latest.stops, t.shortRelativeUnit) : latest.ev.toFixed(1) + ' EV₁₀₀'}
            </small>}
          </button>
        ))}
      </div>}
      {tabs.map(id => (
        <section key={id} id={'panel-' + id} role="tabpanel" aria-labelledby={'tab-' + id}
          ref={id === 'settings' ? settings : id === 'log' ? history : undefined}
          onScroll={id === 'log' ? event => {
            if (!event.currentTarget.hidden) logPosition.current = event.currentTarget.scrollTop
          } : undefined}
          hidden={props.pending || props.tab !== id} className={id === 'meterTab' ? styles.meter : styles.scroll}>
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
