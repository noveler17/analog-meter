// AnalogMeter — Global App State (React Context).

import { useCallback, useEffect, useMemo, useReducer, type ReactNode } from 'react'
import type { EC, FRange, FocalLength35mm, ISO, Preset, SSRange, Device, ZoneIndex } from '../types'
import { AppStateContext } from './context'
import { detectDevice, getMainFocalMm as mainFocal } from '../lib/devices'

export type Theme = 'system' | 'dark' | 'light'

// ---------------------------------------------------------------------------
// 1. localStorage helpers
// ---------------------------------------------------------------------------

const PRESET_KEY = 'analog-meter:presets'
const PRIORITY_KEY = 'analog-meter:priority'
const LAST_ZONE_KEY = 'analog-meter:last-zone'
const THEME_KEY = 'analog-meter:theme'
const MAX_PRESETS = 10

function validRange(value: unknown) {
  return (
    value === null || (Array.isArray(value) && value.length === 2 && value.every(Number.isFinite))
  )
}

function loadPresetsFromStorage(): Preset[] {
  try {
    const raw = localStorage.getItem(PRESET_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter(
        (p) =>
          p &&
          typeof p.name === 'string' &&
          typeof p.id === 'string' &&
          Number.isFinite(p.iso) &&
          p.iso > 0 &&
          Number.isFinite(p.ec) &&
          validRange(p.priorityF) &&
          validRange(p.prioritySS),
      )
      .slice(-MAX_PRESETS)
  } catch {
    return []
  }
}

function savePresetsToStorage(presets: Preset[]): void {
  try {
    localStorage.setItem(PRESET_KEY, JSON.stringify(presets))
  } catch {
    // private mode / quota — 메모리 폴백 (state 는 유지됨).
  }
}

interface PriorityPersist {
  f: FRange | null
  ss: SSRange | null
}

function loadPriorityFromStorage(): PriorityPersist {
  try {
    const raw = localStorage.getItem(PRIORITY_KEY)
    if (!raw) return { f: null, ss: null }
    const parsed = JSON.parse(raw)
    return {
      f: validRange(parsed?.f) ? (parsed.f as FRange) : null,
      ss: validRange(parsed?.ss) ? (parsed.ss as SSRange) : null,
    }
  } catch {
    return { f: null, ss: null }
  }
}

function savePriorityToStorage(p: PriorityPersist): void {
  try {
    localStorage.setItem(PRIORITY_KEY, JSON.stringify(p))
  } catch {
    /* ignore */
  }
}

function loadLastZoneFromStorage(): ZoneIndex {
  try {
    const raw = localStorage.getItem(LAST_ZONE_KEY)
    if (raw === null) return 5
    const n = Number(raw)
    if (Number.isInteger(n) && n >= 3 && n <= 7) return n as ZoneIndex
    return 5
  } catch {
    return 5
  }
}

function saveLastZoneToStorage(z: ZoneIndex): void {
  try {
    localStorage.setItem(LAST_ZONE_KEY, String(z))
  } catch {
    /* ignore */
  }
}

function loadThemeFromStorage(): Theme {
  try {
    const raw = localStorage.getItem(THEME_KEY)
    if (raw === 'dark' || raw === 'light' || raw === 'system') return raw
    return 'system'
  } catch {
    return 'system'
  }
}

function saveThemeToStorage(t: Theme): void {
  try {
    localStorage.setItem(THEME_KEY, t)
  } catch {
    /* ignore */
  }
}

// ---------------------------------------------------------------------------
// 2. State shape & reducer
// ---------------------------------------------------------------------------

export interface AppStateValue {
  iso: ISO
  ec: EC
  focalLength35mm: FocalLength35mm
  device: Device | null
  priorityF: FRange | null
  prioritySS: SSRange | null
  zoneSysEnabled: boolean
  /** Zone System 모드에서 사용자가 선택한 목표 Zone. */
  selectedZone: ZoneIndex | null
  /** 마지막으로 사용자가 선택했던 Zone — 다음에 ZS 켤 때 복원. 영속. */
  lastSelectedZone: ZoneIndex
  presets: Preset[]
  theme: Theme
}

type Action =
  | { type: 'set-iso'; iso: ISO }
  | { type: 'set-ec'; ec: EC }
  | { type: 'set-focal-length'; focalLength35mm: FocalLength35mm }
  | { type: 'set-device'; device: Device | null }
  | { type: 'set-priority'; priorityF: FRange | null; prioritySS: SSRange | null }
  | { type: 'set-zone-sys'; enabled: boolean }
  | { type: 'select-zone'; zone: ZoneIndex }
  | { type: 'set-presets'; presets: Preset[] }
  | { type: 'apply-preset'; preset: Preset; mainMm: FocalLength35mm }
  | { type: 'set-theme'; theme: Theme }

function reducer(state: AppStateValue, action: Action): AppStateValue {
  switch (action.type) {
    case 'set-iso':
      return { ...state, iso: action.iso }
    case 'set-ec':
      return { ...state, ec: action.ec }
    case 'set-focal-length':
      return { ...state, focalLength35mm: action.focalLength35mm }
    case 'set-device': {
      const nextMain = mainFocal(action.device)
      const focal = state.focalLength35mm > 0 ? state.focalLength35mm : nextMain
      return { ...state, device: action.device, focalLength35mm: focal }
    }
    case 'set-priority':
      return {
        ...state,
        priorityF: action.priorityF,
        prioritySS: action.prioritySS,
      }
    case 'set-zone-sys':
      // 토글 ON 시 기본/마지막 zone 복원(기본 Zone V). OFF 시 spot/selection 정리.
      return action.enabled
        ? {
            ...state,
            zoneSysEnabled: true,
            selectedZone: state.lastSelectedZone,
          }
        : {
            ...state,
            zoneSysEnabled: false,
            selectedZone: null,
          }
    case 'select-zone':
      return {
        ...state,
        selectedZone: action.zone,
        lastSelectedZone: action.zone,
      }
    case 'set-presets':
      return { ...state, presets: action.presets }
    case 'apply-preset': {
      const p = action.preset
      const focal =
        typeof p.focalLength35mm === 'number' && p.focalLength35mm > 0
          ? p.focalLength35mm
          : typeof p.focalZoom === 'number'
            ? p.focalZoom * action.mainMm
            : action.mainMm
      return {
        ...state,
        iso: p.iso,
        ec: p.ec,
        focalLength35mm: Math.max(action.mainMm, focal),
        priorityF: p.priorityF,
        prioritySS: p.prioritySS,
      }
    }
    case 'set-theme':
      return { ...state, theme: action.theme }
    default:
      return state
  }
}

const initialState: AppStateValue = {
  iso: 100,
  ec: 0,
  focalLength35mm: 24,
  device: null,
  priorityF: null,
  prioritySS: null,
  zoneSysEnabled: false,
  selectedZone: null,
  lastSelectedZone: 5,
  presets: [],
  theme: 'system',
}

// ---------------------------------------------------------------------------
// 3. Context
// ---------------------------------------------------------------------------

export interface AppStateAPI extends AppStateValue {
  setISO: (v: ISO) => void
  setEC: (v: EC) => void
  setFocalLength35mm: (v: FocalLength35mm) => void
  setDevice: (d: Device | null) => void
  setPriority: (f: FRange | null, ss: SSRange | null) => void
  setZoneSysEnabled: (b: boolean) => void
  setSelectedZone: (z: ZoneIndex) => void
  setTheme: (t: Theme) => void
  savePreset: (name: string) => void
  loadPreset: (id: string) => void
  deletePreset: (id: string) => void
}

export function AppStateProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, initialState, (initial) => {
    const device = detectDevice(navigator.userAgent)
    const priority = loadPriorityFromStorage()
    return {
      ...initial,
      device,
      focalLength35mm: mainFocal(device),
      presets: loadPresetsFromStorage(),
      theme: loadThemeFromStorage(),
      priorityF: priority.f,
      prioritySS: priority.ss,
      lastSelectedZone: loadLastZoneFromStorage(),
    }
  })

  // 2) Preset/Priority/LastZone/Theme 변경 시 localStorage 동기화.
  useEffect(() => {
    savePresetsToStorage(state.presets)
  }, [state.presets])

  useEffect(() => {
    savePriorityToStorage({ f: state.priorityF, ss: state.prioritySS })
  }, [state.priorityF, state.prioritySS])

  useEffect(() => {
    saveLastZoneToStorage(state.lastSelectedZone)
  }, [state.lastSelectedZone])

  useEffect(() => {
    saveThemeToStorage(state.theme)
  }, [state.theme])

  // 3) 액션 디스패처 — 안정 참조.
  const setISO = useCallback((v: ISO) => dispatch({ type: 'set-iso', iso: v }), [])
  const setEC = useCallback((v: EC) => dispatch({ type: 'set-ec', ec: v }), [])
  const setFocalLength35mm = useCallback(
    (v: FocalLength35mm) => dispatch({ type: 'set-focal-length', focalLength35mm: v }),
    [],
  )
  const setDevice = useCallback(
    (d: Device | null) => dispatch({ type: 'set-device', device: d }),
    [],
  )
  const setPriority = useCallback(
    (f: FRange | null, ss: SSRange | null) =>
      dispatch({ type: 'set-priority', priorityF: f, prioritySS: ss }),
    [],
  )
  const setZoneSysEnabled = useCallback(
    (b: boolean) => dispatch({ type: 'set-zone-sys', enabled: b }),
    [],
  )
  const setSelectedZone = useCallback(
    (z: ZoneIndex) => dispatch({ type: 'select-zone', zone: z }),
    [],
  )
  const setTheme = useCallback((t: Theme) => dispatch({ type: 'set-theme', theme: t }), [])

  const savePreset = useCallback(
    (name: string) => {
      const preset: Preset = {
        id: `preset-${Date.now()}`,
        name: name || `Preset ${state.presets.length + 1}`,
        iso: state.iso,
        ec: state.ec,
        focalLength35mm: state.focalLength35mm,
        priorityF: state.priorityF,
        prioritySS: state.prioritySS,
        savedAt: Date.now(),
      }
      const updated = [...state.presets, preset].slice(-MAX_PRESETS)
      dispatch({ type: 'set-presets', presets: updated })
    },
    [state.iso, state.ec, state.focalLength35mm, state.priorityF, state.prioritySS, state.presets],
  )

  const loadPreset = useCallback(
    (id: string) => {
      const preset = state.presets.find((p) => p.id === id)
      if (preset) {
        dispatch({
          type: 'apply-preset',
          preset,
          mainMm: mainFocal(state.device),
        })
      }
    },
    [state.presets, state.device],
  )

  const deletePreset = useCallback(
    (id: string) => {
      const updated = state.presets.filter((p) => p.id !== id)
      dispatch({ type: 'set-presets', presets: updated })
    },
    [state.presets],
  )

  const api = useMemo<AppStateAPI>(
    () => ({
      ...state,
      setISO,
      setEC,
      setFocalLength35mm,
      setDevice,
      setPriority,
      setZoneSysEnabled,
      setSelectedZone,
      setTheme,
      savePreset,
      loadPreset,
      deletePreset,
    }),
    [
      state,
      setISO,
      setEC,
      setFocalLength35mm,
      setDevice,
      setPriority,
      setZoneSysEnabled,
      setSelectedZone,
      setTheme,
      savePreset,
      loadPreset,
      deletePreset,
    ],
  )

  return <AppStateContext.Provider value={api}>{children}</AppStateContext.Provider>
}
