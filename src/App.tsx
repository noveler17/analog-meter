// AnalogMeter — App shell.
// Fixed Top (카메라) / Zone Section (옵션) / Variable Center (콤보) / Fixed Bottom (다이얼) 레이아웃.
// 측정은 스냅샷 모델 — MEASURE 버튼으로만 트리거 (첫 프레임 자동 측정 없음).
// ZS 모드: Zone 먼저 선택 → 화면 탭 → 즉시 Measure.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CameraPreview, type CameraPreviewHandle } from './components/CameraPreview/CameraPreview'
import { ZoneBar } from './components/ZoneSystem/ZoneBar'
import { SpotMeter } from './components/ZoneSystem/SpotMeter'
import { ZSysToggle } from './components/ZoneSystem/ZSysToggle'
import { ComboPairsList } from './components/ComboPairs/ComboPairsList'
import { ISODial } from './components/Dials/ISODial'
import { ECDial } from './components/Dials/ECDial'
import { FocalDial } from './components/Dials/FocalDial'
import { MeasureButton } from './components/MeasureButton/MeasureButton'
import { PresetPanel } from './components/Presets/PresetPanel'
import { useAppState, type AppStateValue, type Theme } from './state/appState'
import { startCamera, type CameraSession } from './lib/camera'
import { focalLengthToZoom, zoomToFocalLength } from './lib/devices'
import {
  applyHighlight,
  generateCombos,
  sortByPriority,
} from './lib/exposure-engine'
import type { EVResult, Point, ZoneIndex } from './types'

import styles from './App.module.css'

function exposure(evRaw: number, measuredAt: number, state: AppStateValue): EVResult {
  const { iso, priorityF, prioritySS, selectedZone } = state
  const ec = selectedZone === null ? state.ec : 0
  const ev = evRaw + Math.log2(iso / 100) - ec - ((selectedZone ?? 5) - 5)
  const pairs = sortByPriority(applyHighlight(generateCombos(ev), priorityF, prioritySS))
  return { evRaw, measuredAt, targetZone: selectedZone, ev, iso, ec, priorityF, prioritySS, pairs }
}

export default function App() {
  const state = useAppState()
  // 안정 참조 — 비동기 onMessage 콜백에서 최신 state 읽기 위해 사용.
  const stateRef = useRef(state)
  stateRef.current = state

  const previewRef = useRef<CameraPreviewHandle | null>(null)
  const sessionRef = useRef<CameraSession | null>(null)
  const initialFocal = useRef(state.focalLength35mm)
  const pendingSpot = useRef<Point>()
  const reading = state.reading
  function displayedResult() {
    if (!reading) return null
    const base = reading.result
    const zone = state.selectedZone
    if (base.iso === state.iso && base.priorityF === state.priorityF && base.prioritySS === state.prioritySS &&
        base.ec === (zone === null ? state.ec : 0) && base.targetZone === zone) return base
    return exposure(base.evRaw, base.measuredAt, state)
  }
  const result = displayedResult()
  const needsSpot = state.zoneSysEnabled && !reading?.spot
  const [attempt, retry] = useState(0)
  const [ready, setReady] = useState(false)
  const [cameraError, setCameraError] = useState<string | null>(null)

  const [presetMode, setPresetMode] = useState<'save' | 'load' | null>(null)

  const focalZoom = useMemo(
    () => focalLengthToZoom(state.focalLength35mm, state.device),
    [state.focalLength35mm, state.device],
  )

  // ---- 테마 적용 — document.documentElement.dataset.theme ----
  useEffect(() => {
    if (state.theme === 'system') {
      const mq = window.matchMedia('(prefers-color-scheme: dark)')
      const apply = () => {
        document.documentElement.dataset.theme = mq.matches ? 'dark' : 'light'
      }
      apply()
      mq.addEventListener('change', apply)
      return () => mq.removeEventListener('change', apply)
    } else {
      document.documentElement.dataset.theme = state.theme
    }
  }, [state.theme])

  // ---- 카메라 + Worker 부팅 (재시도마다 세션 교체) ----
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    const fail = (message: string) => {
      controller.abort()
      sessionRef.current = null
      setReady(false)
      setCameraError(message)
    }
    const video = previewRef.current?.getVideoElement()
    if (!video) return

    ;(async () => {
      try {
        const session = await startCamera({
          video,
          signal,
          onError: fail,
          onReading: (evRaw, zone, measuredAt) => {
            const cur = stateRef.current
            cur.pushMeasure({ result: exposure(evRaw, measuredAt, cur), zone, spot: pendingSpot.current })
          },
        })
        if (signal.aborted) return
        const current = stateRef.current
        if (attempt === 0 && session.detectedZoom !== undefined && current.focalLength35mm === initialFocal.current) {
          current.setFocalLength35mm(zoomToFocalLength(session.detectedZoom, current.device))
        }
        sessionRef.current = session
        setReady(true)
      } catch (err) {
        if (signal.aborted) return
        fail(err instanceof Error && err.name === 'NotAllowedError'
          ? 'Allow camera access in site settings, then retry.'
          : 'Check camera access and close other camera apps.')
      }
    })()

    return () => {
      controller.abort()
      sessionRef.current = null
    }
  }, [attempt])

  function measure(spot?: Point) {
    pendingSpot.current = spot
    const source = spot && previewRef.current?.containerToSource(spot.x, spot.y)
    void sessionRef.current?.measure(source)
  }

  function handleMeasure() {
    if (cameraError) {
      setCameraError(null)
      retry((count) => count + 1)
    } else if (!needsSpot) {
      measure(reading?.spot)
    }
  }

  const spotDisplayZone: ZoneIndex = state.selectedZone ?? state.lastSelectedZone

  // 테마 프롭
  const handleThemeChange = useCallback(
    (t: Theme) => state.setTheme(t),
    [state],
  )

  return (
    <div className={styles.app}>
      {/* Fixed Top — 카메라 + Zone Bar (와이드 레이아웃에선 좌측 패널) */}
      <div className={styles.leftPanel}>
        <header className={styles.topSection}>
          <CameraPreview
            ref={previewRef}
            ev={result?.ev ?? null}
            focalZoom={focalZoom}
            zoneSysEnabled={state.zoneSysEnabled}
            errorMessage={cameraError}
            onTap={state.zoneSysEnabled ? (x, y) => measure({ x, y }) : undefined}
          >
            <ZSysToggle
              enabled={state.zoneSysEnabled}
              onChange={(b) => {
                sessionRef.current?.cancelPending()
                state.setZoneSysEnabled(b)
              }}
            />
            {reading?.spot && result && (
              <SpotMeter {...reading.spot} zone={spotDisplayZone} ev={result.ev} />
            )}
          </CameraPreview>
        </header>

        {/* Zone Section — ZS ON 시 카메라 아래 가로 스트립 */}
        {state.zoneSysEnabled && (
          <div className={styles.zoneSection}>
            <ZoneBar
              orientation="horizontal"
              currentZone={reading?.zone ?? null}
              selectedZone={state.selectedZone}
              onSelectZone={state.setSelectedZone}
            />
          </div>
        )}
      </div>

      {/* 우측 패널 — Variable Center + Fixed Bottom (와이드 레이아웃) */}
      <div className={styles.rightPanel}>
        {/* Variable Center */}
        <main className={styles.centerSection}>
          <ComboPairsList
            pairs={result?.pairs ?? []}
            hint={cameraError ? 'CAMERA UNAVAILABLE' : !ready ? 'WAITING FOR CAMERA' :
              needsSpot ? 'SELECT A ZONE AND TAP THE PREVIEW' : !result ? 'TAP MEASURE TO START' : undefined}
            priorityF={state.priorityF}
            prioritySS={state.prioritySS}
            onChangePriority={(f, ss) => state.setPriority(f, ss)}
            presetCount={state.presets.length}
            onSaveClick={() => setPresetMode('save')}
            onLoadClick={() => setPresetMode('load')}
            theme={state.theme}
            onThemeChange={handleThemeChange}
          />
        </main>

        {/* Fixed Bottom */}
        <footer className={styles.bottomSection}>
          <MeasureButton
            onMeasure={handleMeasure}
            label={cameraError ? 'RETRY CAMERA' : !ready ? 'STARTING CAMERA…' :
              needsSpot ? 'TAP PREVIEW' : reading?.spot ? 'REMEASURE SPOT' : 'MEASURE'}
            disabled={!cameraError && (!ready || needsSpot)}
            lastMeasuredAt={ready ? result?.measuredAt : null}
          />
          <div className={styles.dialStack}>
            <FocalDial
              value={state.focalLength35mm}
              onChange={state.setFocalLength35mm}
              device={state.device}
            />
            <div className={styles.dialDivider} />
            <ISODial value={state.iso} onChange={state.setISO} />
            {!state.zoneSysEnabled && (
              <>
                <div className={styles.dialDivider} />
                <ECDial value={state.ec} onChange={state.setEC} />
              </>
            )}
          </div>
          {presetMode && (
            <PresetPanel
              mode={presetMode}
              presets={state.presets}
              onSave={state.savePreset}
              onLoad={state.loadPreset}
              onDelete={state.deletePreset}
              onClose={() => setPresetMode(null)}
            />
          )}
        </footer>
      </div>
    </div>
  )
}
