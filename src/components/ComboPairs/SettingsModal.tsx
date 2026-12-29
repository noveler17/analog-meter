import { createPortal } from 'react-dom'
import { languages, preference, type Preference } from '../../i18n/language'
import { useLocale } from '../../i18n/context'
import { meteringSpeed, type Film } from '../../lib/film'
import { FilmButton } from '../FilmSpeed'
import { useLayoutEffect, useState, type ReactNode } from 'react'
import { restoreGear, scales, type Gear } from '../../lib/gear'
import { sameGear, sameRange } from '../../state/presets'
import { useAppState } from '../../state/context'
import type { FRange, SSRange } from '../../types'
import { formatAperture, formatShutter } from '../../lib/exposure-engine'
import type { Theme, Conditions } from '../../state/appState'
import { PresetPanel } from '../Presets/PresetPanel'
import modal from '../Modal.module.css'
import styles from './SettingsModal.module.css'

const GITHUB_ISSUES_URL = 'https://github.com/noveler17/analog-meter/issues'

export interface InlineSetup {
  filmSlot: HTMLDivElement | null
  render: (apply: () => Conditions, changed: boolean) => ReactNode
  onDirty: (dirty: boolean) => void
  spot?: boolean
  editing: boolean
  ready: boolean
  finish: () => void
}

interface SettingsModalProps {
  priorityF: FRange | null
  prioritySS: SSRange | null
  theme: Theme
  onApply: (f: FRange | null, ss: SSRange | null, gear: Gear) => void
  onThemeChange: (t: Theme) => void
  onClose: () => void
  onLoad: (id: string) => void
  activePresetName?: string
  inline: InlineSetup
}

// Distances between stops are ratios. Both scales always contain their endpoints.
function fitRange([a, b]: FRange, stops: number[]): FRange {
  const nearest = (target: number) => stops.reduce((best, v) =>
    Math.abs(Math.log2(v / target)) < Math.abs(Math.log2(best / target)) ? v : best)
  return [nearest(a), nearest(b)]
}

type Panel = 'save' | 'load'

// Presets replace the shooting draft. App preferences survive a preset visit
// and are committed only by Apply, never by saving or loading gear.
export function SettingsModal(props: SettingsModalProps) {
  const { choice } = useLocale()
  const [language, setLanguage] = useState(choice)
  const { leftHand } = useAppState()
  const [draftHand, setDraftHand] = useState(leftHand)
  const [draftTheme, setDraftTheme] = useState(props.theme)
  const [panel, setPanel] = useState<Panel | null>(null)
  const appChanged = language !== choice || draftTheme !== props.theme || leftHand !== draftHand

  if (panel) {
    return <PresetPanel mode={panel} onLoad={props.onLoad}
      onClose={appChanged ? () => setPanel(null) : props.onClose} />
  }
  return <SettingsForm {...props} language={language} setLanguage={setLanguage}
    draftHand={draftHand} setDraftHand={setDraftHand}
    draftTheme={draftTheme} setDraftTheme={setDraftTheme} openPanel={setPanel} returnToApp={appChanged} />
}

interface FormProps extends SettingsModalProps {
  language: Preference
  setLanguage: (value: Preference) => void
  draftHand: boolean
  setDraftHand: (value: boolean) => void
  draftTheme: Theme
  setDraftTheme: (value: Theme) => void
  openPanel: (panel: Panel) => void
  returnToApp: boolean
}

function SettingsForm({
  priorityF, prioritySS, onApply, onThemeChange, onClose, activePresetName,
  inline,
  language, setLanguage, draftHand, setDraftHand, draftTheme, setDraftTheme, openPanel, returnToApp,
}: FormProps) {
  const { t, changeLanguage, choice } = useLocale()
  const state = useAppState()
  const [film, setFilm] = useState<Film>()
  const { iso, expiry, manualEI } = film ?? state
  const [gear, setGear] = useState(state.gear)
  const [fEnabled, setFEnabled] = useState(priorityF !== null)
  const [fDraft, setFDraft] = useState<FRange>(priorityF ?? [1.8, 4])
  const [ssEnabled, setSSEnabled] = useState(prioritySS !== null)
  const [ssDraft, setSSDraft] = useState<SSRange>(prioritySS ?? [1 / 2000, 1 / 100])

  const { apertures, times } = scales(gear.divisions)
  const lens = apertures.map(v => ({ v, label: formatAperture(v) }))
  const shutter = [...times].reverse().map(v => ({ v, label: formatShutter(v) }))
  const stops = Array.from({ length: 21 }, (_, v) => ({ v, label: v ? v + ' EV' : t.off }))
  const fOptions = lens.filter(({ v }) => v >= gear.wide && v <= gear.narrow)
  const ssOptions = shutter.filter(({ v }) => v >= gear.fastest && v <= gear.slowest)
  const fFit = fitRange(fDraft, fOptions.map(o => o.v))
  const ssFit = fitRange(ssDraft, ssOptions.map(o => o.v))
  // Preserve legacy preferences on unrelated edits, even when they miss a physical stop.
  const stepsChanged = gear.divisions !== state.gear.divisions
  const fChanged = stepsChanged || gear.wide !== state.gear.wide || gear.narrow !== state.gear.narrow
  const ssChanged = stepsChanged || gear.fastest !== state.gear.fastest || gear.slowest !== state.gear.slowest
  const fRange = fChanged || !sameRange(priorityF, fDraft) ? fFit : fDraft
  const ssRange = ssChanged || !sameRange(prioritySS, ssDraft) ? ssFit : ssDraft
  const f = fEnabled ? fRange : null
  const ss = ssEnabled ? ssRange : null
  const dirty = iso !== state.iso || expiry !== state.expiry || manualEI !== state.manualEI ||
    !sameRange(f, priorityF) || !sameRange(ss, prioritySS) ||
    !sameGear({ ...gear, hold: state.gear.hold }, state.gear)

  const limits = [
    [gear.wide, gear.narrow].map(formatAperture).join(t.to),
    [gear.fastest, gear.slowest].map(formatShutter).join(t.to),
  ].join(', ')
  const preferred = [
    f?.map(formatAperture).join(t.to),
    ss?.map(formatShutter).join(t.to),
  ].filter(Boolean).join(', ') || t.off
  const apply = () => {
    changeLanguage(language)
    onThemeChange(draftTheme)
    state.setLeftHand(draftHand)
    const applied = restoreGear({ ...gear, hold: state.gear.hold })
    if (film) {
      state.setFilm(film)
      setFilm(undefined)
    }
    onApply(f, ss, applied)
    return { gear: applied, priorityF: f, prioritySS: ss, iso, ei: meteringSpeed(film ?? state), expiry }
  }

  const changed = dirty || draftHand !== state.leftHand || draftTheme !== state.theme || language !== choice
  const onDirty = inline.onDirty
  useLayoutEffect(() => { onDirty(changed) }, [changed, onDirty])
  const ndControl = <SelectStop label={t.nd} options={stops} value={gear.nd}
    onChange={nd => setGear({ ...gear, nd })} />
  const presets = (
    <section className={styles.presets} aria-label={t.presets}>
      <div>
        <strong>{t.presets}</strong>
        {dirty ? <span role="status">{t.dirty}</span> :
          activePresetName && <span title={activePresetName}>{activePresetName}</span>}
      </div>
      <button type="button" disabled={dirty || inline.editing} onClick={() => openPanel('save')}>{t.save}</button>
      <button type="button" disabled={dirty || inline.editing || !state.presets.length} onClick={() => openPanel('load')}>{t.load}</button>
    </section>
  )
  const equipment = (
    <Group title={t.gear} detail={limits}>
      <div className={styles.rangeRow}>
        <SelectStop label={t.widest} options={lens} value={gear.wide}
          onChange={wide => setGear({ ...gear, wide, narrow: Math.max(wide, gear.narrow) })} />
        <SelectStop label={t.narrowest} options={lens} value={gear.narrow}
          onChange={narrow => setGear({ ...gear, narrow, wide: Math.min(narrow, gear.wide) })} />
      </div>
      <div className={styles.rangeRow}>
        <SelectStop label={t.shortest} options={shutter} value={gear.fastest}
          onChange={fastest => setGear({ ...gear, fastest, slowest: Math.max(fastest, gear.slowest) })} />
        <SelectStop label={t.longest} options={shutter} value={gear.slowest}
          onChange={slowest => setGear({ ...gear, slowest, fastest: Math.min(slowest, gear.fastest) })} />
      </div>
      <SelectStop label={t.steps} value={gear.divisions}
        options={[{v:3, label:'1/3'}, {v:2, label:'1/2'}, {v:1, label:t.full}]}
        onChange={divisions => setGear(restoreGear({ ...gear, divisions }))} />
      <label className={styles.toggleLabel}>
        <input type="checkbox" checked={gear.bulb && state.gear.hold === 'aperture'}
          disabled={state.gear.hold === 'shutter'} onChange={e => setGear({ ...gear, bulb: e.target.checked })} />
        {t.bulbHint}
      </label>
    </Group>
  )
  return (
    <>
      <div className={styles.quick}>
        {inline.filmSlot && createPortal(
          <FilmButton ec={inline.spot ? 0 : state.ec} film={film} onSelect={setFilm} />, inline.filmSlot
        )}
        {ndControl}
      </div>
      {!inline.editing && <div className={styles.equipment}>{equipment}</div>}
      {inline.render(apply, changed)}
      <div className={styles.groups}>
        {inline.editing && equipment}
        <Group title={t.priority} detail={preferred}>

          <PriorityRange
            title={t.aperturePriority} labels={[t.min, t.max]}
            enabled={fEnabled} setEnabled={setFEnabled}
            range={fRange} fit={fFit} onChange={setFDraft}
            options={fOptions} format={formatAperture}
          />
          <PriorityRange
            title={t.shutterPriority} labels={[t.fastest, t.slowest]}
            enabled={ssEnabled} setEnabled={setSSEnabled}
            range={ssRange} fit={ssFit} onChange={setSSDraft}
            options={ssOptions} format={formatShutter}
          />
          <p className={modal.hint}>{t.rangeHint}</p>
        </Group>

        <Group title={t.latitude} detail={gear.latitude ? gear.latitude + ' EV' : t.off}>
          <div className={styles.rangeRow}>
            <SelectStop label={t.latitude} options={stops} value={gear.latitude}
              onChange={latitude => setGear({ ...gear, latitude })} />
          </div>
          <p className={modal.hint}>{t.filmHint}</p>
        </Group>

        <Group title={t.presets} detail={activePresetName ?? ''}>{presets}</Group>
        <Group title={t.appSettings} detail={t.language + ', ' + t.theme} initiallyOpen={returnToApp}>
          <label className={modal.field}>
            {t.language}
            <select className={modal.selectInput} value={language} onChange={e => setLanguage(preference(e.target.value))}>
              <option value="system">{t.automatic}</option>
              {Object.entries(languages).map(([code, { name }]) => (
                <option key={code} value={code} lang={code}>{name}</option>
              ))}
            </select>
          </label>

          <label className={styles.hand}>
            <input type="checkbox" checked={draftHand} onChange={e => setDraftHand(e.target.checked)} />
            {t.leftHand}
          </label>
          {/* Theme */}
          <fieldset className={styles.modalGroup}>
            <legend className={styles.modalLegend}>
              <span className={styles.modalGroupTitle}>{t.theme}</span>
            </legend>
            <div className={styles.themeRow}>
              {(['system', 'dark', 'light'] as const).map((mode) => (
                <label key={mode} className={styles.themeOption}>
                  <input
                    type="radio"
                    name="theme"
                    value={mode}
                    checked={draftTheme === mode}
                    onChange={() => setDraftTheme(mode)}
                  />
                  <span className={styles.themeLabel}>
                    {t[mode]}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>

          {/* GitHub 링크 */}
          <a
            href={GITHUB_ISSUES_URL}
            target="_blank"
            rel="noopener noreferrer"
            className={styles.githubLink}
          >
            <GithubIcon />
            {t.report}
          </a>
        </Group>
      </div>
      {changed && !inline.editing && <footer className={modal.actions} data-ready={inline.ready}>
        <button type="button" className={modal.action} onClick={onClose}>
          {t.cancelUpper}
        </button>
        <button type="button" className={modal.primary} onClick={() => {
          apply()
          inline.finish()
        }}>{inline.ready ? t.applyPairs : t.applyUpper}</button>
      </footer>}
    </>
  )
}

interface GroupProps {
  title: string
  detail: string
  initiallyOpen?: boolean
  onOpenChange?: (open: boolean) => void
  children: ReactNode
}

export function Group({ title, detail, initiallyOpen, onOpenChange, children }: GroupProps) {
  const [open, setOpen] = useState(initiallyOpen ?? false)
  return (
    <details className={styles.group} open={open}
      onToggle={({ currentTarget }) => {
        setOpen(currentTarget.open)
        onOpenChange?.(currentTarget.open)
        if (currentTarget.open) currentTarget.scrollIntoView({ block: 'start' })
      }}>
      <summary>
        <strong>{title}</strong>
        <span>{detail}</span>
      </summary>
      <div className={styles.fields}>{children}</div>
    </details>
  )
}

interface SelectStopProps {
  label: string
  value: number
  options: { v: number; label: string }[]
  onChange: (v: number) => void
  formatLegacy?: (v: number) => string
}

function SelectStop({ label, value, options, onChange, formatLegacy }: SelectStopProps) {
  const { t } = useLocale()
  return (
    <label className={styles.selectLabel}>
      <span className={styles.selectCaption}>{label}</span>
      <select
        className={modal.selectInput}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      >
        {formatLegacy && !options.some(o => o.v === value) && (
          <option disabled value={value}>{formatLegacy(value)} {t.saved}</option>
        )}
        {options.map((o) => (
          <option key={o.v} value={o.v}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  )
}

interface PriorityRangeProps {
  title: string
  labels: [string, string]
  enabled: boolean
  setEnabled: (enabled: boolean) => void
  range: [number, number]
  fit: [number, number]
  onChange: (value: [number, number]) => void
  options: SelectStopProps['options']
  format: (value: number) => string
}

function PriorityRange({ title, labels, enabled, setEnabled, range, fit, onChange, options, format }: PriorityRangeProps) {
  return (
    <div role="group" aria-label={title} className={styles.priority}>
      <label className={styles.toggleLabel}>
        <input type="checkbox" checked={enabled} onChange={e => setEnabled(e.target.checked)} />
        {title}
      </label>
      {enabled && (
        <div className={styles.rangeRow}>
          <SelectStop label={labels[0]} value={range[0]} options={options} formatLegacy={format}
            onChange={v => onChange([v, Math.max(v, fit[1])])} />
          <SelectStop label={labels[1]} value={range[1]} options={options} formatLegacy={format}
            onChange={v => onChange([Math.min(v, fit[0]), v])} />
        </div>
      )}
    </div>
  )
}

function GithubIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 98 96"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      style={{ flexShrink: 0 }}
    >
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        fill="currentColor"
        d="M48.854 0C21.839 0 0 22 0 49.217c0 21.756 13.993 40.172 33.405 46.69 2.427.49 3.316-1.059 3.316-2.362 0-1.141-.08-5.052-.08-9.127-13.59 2.934-16.42-5.867-16.42-5.867-2.184-5.704-5.42-7.17-5.42-7.17-4.448-3.015.324-3.015.324-3.015 4.934.326 7.523 5.052 7.523 5.052 4.367 7.496 11.404 5.378 14.235 4.074.404-3.178 1.699-5.378 3.074-6.6-10.839-1.141-22.243-5.378-22.243-24.283 0-5.378 1.94-9.778 5.014-13.2-.485-1.222-2.184-6.275.486-13.038 0 0 4.125-1.304 13.426 5.052a46.97 46.97 0 0 1 12.214-1.63c4.125 0 8.33.571 12.213 1.63 9.302-6.356 13.427-5.052 13.427-5.052 2.67 6.763.97 11.816.485 13.038 3.155 3.422 5.015 7.822 5.015 13.2 0 18.905-11.404 23.06-22.324 24.283 1.78 1.548 3.316 4.481 3.316 9.126 0 6.6-.08 11.897-.08 13.526 0 1.304.89 2.853 3.316 2.364 19.412-6.52 33.405-24.935 33.405-46.691C97.707 22 75.788 0 48.854 0z"
      />
    </svg>
  )
}
