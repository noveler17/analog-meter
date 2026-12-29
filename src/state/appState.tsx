import { readJSON, writeSetting, useSaveOnChange } from './storage'
import { meteringSpeed, restoreRating, type Film } from '../lib/film'
import { EC_VALUES, FOCAL_ZOOM_MAX, ISO_VALUES } from '../tokens'
import { restoreGear, standardGear, type Gear } from '../lib/gear'
// AnalogMeter — Global App State (React Context).

import { useCallback, useMemo, useState, useReducer, type ReactNode } from 'react'
import type { EC, FRange, FocalLength35mm, Preset, SSRange, Device, ZoneIndex } from '../types'
import { MAX_PRESETS, priorities, restorePresets } from './presets'
import { AppStateContext } from './context'
import { detectDevice, getMainFocalMm as mainFocal } from '../lib/devices'

export type Theme = 'system' | 'dark' | 'light'

// ---------------------------------------------------------------------------
// 1. localStorage helpers
// ---------------------------------------------------------------------------

const PRESET_KEY = 'analog-meter:presets'
const PRIORITY_KEY = 'analog-meter:priority'
const LAST_ZONE_KEY = 'analog-meter:last-zone'
const FILM_ISO_KEY = 'analog-meter:film-iso'
const PHOTO_KEY = 'analog-meter:photo-portrait'
const THEME_KEY = 'analog-meter:theme'

interface PriorityPersist {
  gear?: Gear
  f: FRange | null
  ss: SSRange | null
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

function loadThemeFromStorage(): Theme {
  try {
    const raw = localStorage.getItem(THEME_KEY)
    if (raw === 'dark' || raw === 'light' || raw === 'system') return raw
    return 'system'
  } catch {
    return 'system'
  }
}

// ---------------------------------------------------------------------------
// 2. State shape & reducer
// ---------------------------------------------------------------------------

export interface AppStateValue extends Film {
  gear: Gear
  ec: EC
  focalLength35mm: FocalLength35mm
  device: Device | null
  priorityF: FRange | null
  prioritySS: SSRange | null
  portrait: boolean
  zoneSysEnabled: boolean
  /** Target retained when Zone System is switched off. */
  selectedZone: ZoneIndex
  presets: Preset[]
  activePresetId?: string
  theme: Theme
}

export type Conditions = Pick<AppStateAPI, 'gear' | 'priorityF' | 'prioritySS' | 'iso' | 'ei' | 'expiry'>

type Action =
  | { type: 'set-film'; film: Film }
  | { type: 'toggle-photo' }
  | { type: 'set-ec'; ec: EC }
  | { type: 'set-focal-length'; focalLength35mm: FocalLength35mm }
  | { type: 'set-priority'; gear: Gear; priorityF: FRange | null; prioritySS: SSRange | null }
  | { type: 'set-zone-sys'; enabled: boolean }
  | { type: 'select-zone'; zone: ZoneIndex }
  | { type: 'set-presets'; presets: Preset[]; savedId?: string }
  | { type: 'apply-preset'; preset: Preset }
  | { type: 'set-theme'; theme: Theme }

function reducer(state: AppStateValue, action: Action): AppStateValue {
  switch (action.type) {
    case 'set-film': {
      const { iso, expiry, manualEI } = action.film
      return { ...state, iso, expiry, manualEI }
    }
    case 'toggle-photo':
      return { ...state, portrait: !state.portrait }
    case 'set-ec':
      return { ...state, ec: action.ec }
    case 'set-focal-length':
      return { ...state, focalLength35mm: action.focalLength35mm }
    case 'set-priority':
      return {
        ...state,
        gear: action.gear,
        priorityF: action.priorityF,
        prioritySS: action.prioritySS,
      }
    case 'set-zone-sys':
      return { ...state, zoneSysEnabled: action.enabled }
    case 'select-zone':
      return { ...state, selectedZone: action.zone }
    case 'set-presets':
      return { ...state, presets: action.presets, activePresetId: action.savedId ?? state.activePresetId }
    case 'apply-preset': {
      const p = action.preset
      return {
        ...state,
        activePresetId: p.id,
        zoneSysEnabled: p.zoneSysEnabled ?? state.zoneSysEnabled,
        selectedZone: p.selectedZone ?? state.selectedZone,
        gear: p.gear ?? standardGear,
        iso: p.iso,
        expiry: p.expiry,
        manualEI: p.manualEI,
        ec: p.ec,
        focalLength35mm: p.focalLength35mm,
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
  gear: standardGear,
  iso: 100,
  ec: 0,
  focalLength35mm: 24,
  device: null,
  priorityF: null,
  prioritySS: null,
  portrait: false,
  zoneSysEnabled: false,
  selectedZone: 5,
  presets: [],
  theme: 'system',
}

// ---------------------------------------------------------------------------
// 3. Context
// ---------------------------------------------------------------------------

export interface AppStateAPI extends AppStateValue {
  ei: number
  leftHand: boolean
  setLeftHand: (value: boolean) => void
  setFilm: (film: Film) => void
  togglePhoto: () => void
  setEC: (v: EC) => void
  setFocalLength35mm: (v: FocalLength35mm) => void
  setPriority: (f: FRange | null, ss: SSRange | null, gear: Gear) => void
  setZoneSysEnabled: (b: boolean) => void
  setSelectedZone: (z: ZoneIndex) => void
  setTheme: (t: Theme) => void
  savePreset: (name: string) => boolean
  loadPreset: (id: string) => void
  deletePreset: (id: string) => boolean
}

export function AppStateProvider({ children }: { children: ReactNode }) {
  const [leftHand, setLeftHand] = useState(() => readJSON('analog-meter:left-hand') === true)
  useSaveOnChange('analog-meter:left-hand', JSON.stringify(leftHand))
  const [state, dispatch] = useReducer(reducer, initialState, (initial) => {
    const device = detectDevice(navigator.userAgent)
    const mainMm = mainFocal(device)
    const stored = readJSON(PRIORITY_KEY) as Partial<PriorityPersist> | null
    const film = readJSON(FILM_ISO_KEY)
    const savedISO = film && typeof film === 'object' && 'iso' in film ? film.iso : film
    const iso = ISO_VALUES.find(value => value === savedISO)
    const rating = iso && film && typeof film === 'object'
      ? restoreRating(iso, 'expiry' in film ? film.expiry : undefined, 'manualEI' in film ? film.manualEI : undefined)
      : {}
    const dial = readJSON('analog-meter:dials') as Partial<AppStateValue> | null
    const mm = dial?.focalLength35mm
    const gear = restoreGear(stored?.gear)
    const priority = priorities(stored?.f, stored?.ss, gear)
    return {
      ...initial,
      iso: iso ?? initial.iso,
      ...rating,
      portrait: readJSON(PHOTO_KEY) === true,
      device,
      ec: EC_VALUES.find(v => v === dial?.ec) ?? 0,
      zoneSysEnabled: dial?.zoneSysEnabled === true,
      focalLength35mm: mm && Number.isInteger(mm) && mm >= mainMm && mm <= mainMm * FOCAL_ZOOM_MAX ? mm : mainMm,
      presets: restorePresets(readJSON(PRESET_KEY), mainMm),
      theme: loadThemeFromStorage(),
      gear,
      priorityF: priority.f,
      prioritySS: priority.ss,
      selectedZone: loadLastZoneFromStorage(),
    }
  })

  useSaveOnChange('analog-meter:dials', JSON.stringify({
    ec: state.ec, zoneSysEnabled: state.zoneSysEnabled, focalLength35mm: state.focalLength35mm,
  }))
  useSaveOnChange(FILM_ISO_KEY, JSON.stringify({ iso: state.iso, expiry: state.expiry, manualEI: state.manualEI }))
  useSaveOnChange(PRIORITY_KEY, JSON.stringify({ f: state.priorityF, ss: state.prioritySS, gear: state.gear }))
  useSaveOnChange(LAST_ZONE_KEY, String(state.selectedZone))
  useSaveOnChange(PHOTO_KEY, JSON.stringify(state.portrait))
  useSaveOnChange(THEME_KEY, state.theme)

  // 3) 액션 디스패처 — 안정 참조.
  const setFilm = useCallback((film: Film) => dispatch({ type: 'set-film', film }), [])
  const setEC = useCallback((v: EC) => dispatch({ type: 'set-ec', ec: v }), [])
  const setFocalLength35mm = useCallback(
    (v: FocalLength35mm) => dispatch({ type: 'set-focal-length', focalLength35mm: v }),
    [],
  )
  const setPriority = useCallback(
    (f: FRange | null, ss: SSRange | null, gear: Gear) =>
      dispatch({ type: 'set-priority', gear, priorityF: f, prioritySS: ss }),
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

  const updatePresets = useCallback((presets: Preset[], savedId?: string) => {
    dispatch({ type: 'set-presets', presets, savedId })
    return writeSetting(PRESET_KEY, JSON.stringify(presets))
  }, [])

  const savePreset = useCallback(
    (name: string) => {
      const savedAt = Date.now()
      const preset: Preset = {
        id: `preset-${savedAt}`,
        name,
        gear: state.gear,
        zoneSysEnabled: state.zoneSysEnabled,
        selectedZone: state.selectedZone,
        iso: state.iso,
        expiry: state.expiry,
        manualEI: state.manualEI,
        ec: state.ec,
        focalLength35mm: state.focalLength35mm,
        priorityF: state.priorityF,
        prioritySS: state.prioritySS,
        savedAt,
      }
      const updated = [...state.presets, preset].slice(-MAX_PRESETS)
      return updatePresets(updated, preset.id)
    },
    [state.zoneSysEnabled, state.selectedZone, state.gear, state.iso, state.expiry, state.manualEI, state.ec, state.focalLength35mm, state.priorityF, state.prioritySS, state.presets, updatePresets],
  )

  const loadPreset = useCallback(
    (id: string) => {
      const preset = state.presets.find((p) => p.id === id)
      if (preset) dispatch({ type: 'apply-preset', preset })
    },
    [state.presets],
  )

  const deletePreset = useCallback(
    (id: string) => {
      const updated = state.presets.filter((p) => p.id !== id)
      return updatePresets(updated)
    },
    [state.presets, updatePresets],
  )

  const api = useMemo<AppStateAPI>(
    () => ({
      ...state,
      leftHand, setLeftHand,
      ei: meteringSpeed(state),
      togglePhoto: () => dispatch({ type: 'toggle-photo' }),
      setFilm,
      setEC,
      setFocalLength35mm,
      setPriority,
      setZoneSysEnabled,
      setSelectedZone,
      setTheme,
      savePreset,
      loadPreset,
      deletePreset,
    }),
    [
      state, leftHand,
      setFilm,
      setEC,
      setFocalLength35mm,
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
