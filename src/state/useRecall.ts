import { useCallback, useState } from 'react'
import { useLocale } from '../i18n/context'
import { meteringSpeed, type Film } from '../lib/film'
import { savedCapture, savedExposure } from '../lib/saved-exposure'
import { useAppState } from './context'
import type { Choice, useMeterLog } from './useMeterLog'

interface Draft {
  id: number
  film?: Film
  ev?: number
  ec?: number
  choice?: Choice
}

export function useRecall(log: ReturnType<typeof useMeterLog>) {
  const { gear } = useAppState()
  const { language, t } = useLocale()
  const [draft, setDraft] = useState<Draft>()
  const recall = useCallback((id?: number) => setDraft(id === undefined ? undefined : { id }), [])
  const entry = log.rows.find(row => row.id === draft?.id)
  const original = entry && savedCapture(entry, gear)
  if (!draft || !entry || !original) return { recall }

  const { film, ec, ev, id } = draft
  const capture = {
    ...original,
    ev: ev ?? original.ev,
    area: ec !== undefined && 'ec' in original.area ? { ...original.area, ec } : original.area,
    ...(film && { iso: film.iso, expiry: film.expiry, ei: film.expiry || film.manualEI ? meteringSpeed(film) : undefined }),
  }
  const choice = draft.choice ?? entry.choice
  const result = savedExposure({ ...entry, choice }, capture)
  const time = new Date(id).toLocaleTimeString(language, { hour: '2-digit', minute: '2-digit', hour12: false })
  function patch(values: Partial<Omit<Draft, 'id'>>) {
    setDraft(prev => prev?.id === id ? { ...prev, ...values } : prev)
  }
  return { recall, review: {
    id, capture, result, film, legacy: !entry.capture,
    label: t.savedReading + ' ' + time,
    referenceEV: choice?.referenceEV,
    setReference: (referenceEV?: number) => {
      patch({ choice: undefined })
      log.choose(id, { hold: capture.gear.hold, value: null, referenceEV })
    },
    setEV: (ev: number) => patch({ ev }),
    setEC: (ec: number) => patch({ ec }),
    setFilm: (film: NonNullable<Draft['film']>) => patch({ film }),
    select: (value: number | null, hold = result?.gear.hold ?? capture.gear.hold) => {
      const next = { hold, value, referenceEV: choice?.referenceEV }
      // A pair tried with temporary conditions belongs only to this preview.
      if (film || ec !== undefined || ev !== undefined) patch({ choice: next })
      else log.choose(id, next)
    },
  } }
}

export type Review = NonNullable<ReturnType<typeof useRecall>['review']>
