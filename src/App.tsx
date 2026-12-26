import { useEffect, useState } from 'react'
import { CameraPreview } from './components/CameraPreview/CameraPreview'
import { ManualMeter } from './components/ManualMeter'
import { ComboPairsList } from './components/ComboPairs/ComboPairsList'
import { ISODial } from './components/Dials/ISODial'
import { ECDial } from './components/Dials/ECDial'
import { PresetPanel } from './components/Presets/PresetPanel'
import { AppStateProvider } from './state/appState'
import { useAppState } from './state/context'
import { applyHighlight, exposureEV, generateCombos, sortByPriority } from './lib/exposure-engine'
import styles from './App.module.css'

function AppShell() {
  const state = useAppState()
  const [camera, setCamera] = useState(false)
  const [aperture, setAperture] = useState<number | null>(null)
  const [manual, setManual] = useState(12)
  const [reading, setReading] = useState<number | null>(null)
  const [panel, setPanel] = useState<'save' | 'load' | null>(null)
  const zone = camera && state.zoneSysEnabled ? state.lastSelectedZone : undefined
  const raw = camera ? reading : manual
  const ev = raw === null ? null : exposureEV(raw, state.iso, state.ec, zone)
  const pairs =
    ev === null
      ? []
      : sortByPriority(applyHighlight(generateCombos(ev), state.priorityF, state.prioritySS))

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const apply = () => {
      document.documentElement.dataset.theme =
        state.theme === 'system' ? (mq.matches ? 'dark' : 'light') : state.theme
    }
    apply()
    mq.addEventListener('change', apply)
    return () => mq.removeEventListener('change', apply)
  }, [state.theme])

  return (
    <div className={styles.app}>
      <section className={styles.leftPanel}>
        <header className={styles.brand}>
          <svg width="26" height="26" viewBox="-13 -13 26 26" aria-hidden="true">
            {Array.from({ length: 6 }, (_, i) => (
              <path
                key={i}
                transform={'rotate(' + i * 60 + ')'}
                d="M-11.314 -4 A12 12 0 0 1 -2.193 -11.798 L2.309 -4 Z"
                stroke="var(--bg)"
                strokeWidth=".55"
                fill="var(--green)"
              />
            ))}
          </svg>
          AnalogMeter
        </header>
        <nav className={styles.modes} aria-label="Meter mode">
          <button
            aria-pressed={!camera}
            onClick={() => {
              setCamera(false)
              setReading(null)
            }}
          >
            Manual EV
          </button>
          <button aria-pressed={camera} onClick={() => setCamera(true)}>
            Camera
          </button>
        </nav>
        {camera ? (
          <CameraPreview onRead={setReading} />
        ) : (
          <ManualMeter value={manual} change={setManual} />
        )}
      </section>
      <main className={styles.rightPanel}>
        <ComboPairsList
          aperture={aperture}
          setAperture={setAperture}
          pairs={pairs}
          unmeasured={ev === null}
          ev={ev}
          priorityF={state.priorityF}
          prioritySS={state.prioritySS}
          onChangePriority={state.setPriority}
          presetCount={state.presets.length}
          onSaveClick={() => setPanel('save')}
          onLoadClick={() => setPanel('load')}
          theme={state.theme}
          onThemeChange={state.setTheme}
        />
        <footer className={styles.dialStack}>
          <ISODial value={state.iso} onChange={state.setISO} />
          {zone === undefined ? (
            <ECDial value={state.ec} onChange={state.setEC} />
          ) : (
            <small>
              Zone placement {zone - 5 > 0 ? '+' : ''}
              {zone - 5} EV · EC paused
            </small>
          )}
        </footer>
        {panel && (
          <PresetPanel
            presets={state.presets}
            onSave={state.savePreset}
            onLoad={(id) => {
              setAperture(null)
              state.loadPreset(id)
            }}
            onDelete={state.deletePreset}
            drawerOpen={panel === 'load'}
            onDrawerClose={() => setPanel(null)}
            naming={panel === 'save'}
            onNamingCancel={() => setPanel(null)}
          />
        )}
      </main>
    </div>
  )
}

export default function App() {
  return (
    <AppStateProvider>
      <AppShell />
    </AppStateProvider>
  )
}
