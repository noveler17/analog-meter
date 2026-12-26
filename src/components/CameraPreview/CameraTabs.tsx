import { useRef, type ReactNode } from 'react'
import { useLocale } from '../../i18n/context'
import { useAppState } from '../../state/context'
import { presetLabel, sameRange } from '../../state/presets'
import { SettingsModal } from '../ComboPairs/SettingsModal'
import styles from './CameraTabs.module.css'

const tabs = ['meterTab', 'settings', 'log'] as const
export type CameraTab = typeof tabs[number]

interface Props {
  tab: CameraTab
  select: (tab: CameraTab) => void
  meterTab: ReactNode
  settings: ReactNode
  log: ReactNode
}

export function CameraTabs(props: Props) {
  const { t } = useLocale()
  const bar = useRef<HTMLDivElement>(null)
  return (
    <main className={styles.panel}>
      <div ref={bar} role="tablist" aria-label={t.tools} className={styles.tabs}>
        {tabs.map((id, i) => (
          <button key={id} id={'tab-' + id} role="tab" aria-selected={id === props.tab}
            aria-controls={'panel-' + id} tabIndex={id === props.tab ? 0 : -1}
            onClick={() => props.select(id)}
            onKeyDown={event => {
              const index = { ArrowLeft: i + 2, ArrowRight: i + 1, Home: 0, End: 2 }[event.key]
              if (index === undefined) return
              event.preventDefault()
              props.select(tabs[index % tabs.length])
              bar.current?.querySelectorAll('button')[index % tabs.length].focus()
            }}>{t[id]}</button>
        ))}
      </div>
      {tabs.map(id => (
        <section key={id} id={'panel-' + id} role="tabpanel" aria-labelledby={'tab-' + id}
          hidden={props.tab !== id} className={id === 'meterTab' ? styles.meter : styles.scroll}>
          {/* Keep drafts mounted. Recreate the results list when it has a measurable width. */}
          {(id === 'settings' || id === props.tab) && props[id]}
        </section>
      ))}
    </main>
  )
}

export function CameraSettings({ clearSelection, close }: { clearSelection: () => void; close: () => void }) {
  const state = useAppState()
  const { t } = useLocale()
  const { priorityF, prioritySS, theme } = state
  const preset = state.presets.find(p => p.id === state.activePresetId)
  return (
    <SettingsModal inline theme={theme} priorityF={priorityF} prioritySS={prioritySS}
      activePresetName={presetLabel(preset, state, t.edited)}
      onThemeChange={state.setTheme} onClose={close}
      onLoad={id => {
        clearSelection()
        state.loadPreset(id)
      }}
      onApply={(f, ss, gear) => {
        if (!sameRange(f, priorityF) || !sameRange(ss, prioritySS)) clearSelection()
        state.setPriority(f, ss, gear)
        close()
      }}
    />
  )
}
