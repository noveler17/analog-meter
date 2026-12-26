import { languages, preference } from '../../i18n/language'
import { useLocale } from '../../i18n/context'
import { useState } from 'react'
import { restoreGear, scales, type Gear } from '../../lib/gear'
import { sameGear, sameRange } from '../../state/presets'
import { useAppState } from '../../state/context'
import type { FRange, SSRange } from '../../types'
import { formatAperture, formatShutter } from '../../lib/exposure-engine'
import type { Theme } from '../../state/appState'
import { Modal } from '../Modal'
import { PresetPanel } from '../Presets/PresetPanel'
import modal from '../Modal.module.css'
import styles from './ComboPairs.module.css'
import settings from './SettingsModal.module.css'

const GITHUB_ISSUES_URL = 'https://github.com/noveler17/analog-meter/issues'

interface SettingsModalProps {
  priorityF: FRange | null
  prioritySS: SSRange | null
  theme: Theme
  onApply: (f: FRange | null, ss: SSRange | null, gear: Gear) => void
  onThemeChange: (t: Theme) => void
  onClose: () => void
  onLoad: (id: string) => void
  activePresetName?: string
  phoneAperture?: number
  onPhoneApertureChange?: (value: number | undefined) => void
}

// Distances between stops are ratios. Both scales always contain their endpoints.
function fitRange([a, b]: FRange, stops: number[]): FRange {
  const nearest = (target: number) => stops.reduce((best, v) =>
    Math.abs(Math.log2(v / target)) < Math.abs(Math.log2(best / target)) ? v : best)
  return [nearest(a), nearest(b)]
}

export function SettingsModal({
  priorityF,
  prioritySS,
  theme,
  onApply,
  onThemeChange,
  onClose,
  onLoad,
  activePresetName,
  phoneAperture,
  onPhoneApertureChange,
}: SettingsModalProps) {
  const { t, choice, changeLanguage } = useLocale()
  const [language, setLanguage] = useState(choice)
  const state = useAppState()
  const [panel, setPanel] = useState<'save' | 'load' | null>(null)
  const [gear, setGear] = useState(state.gear)
  const [draftTheme, setDraftTheme] = useState(theme)
  const [phone, setPhone] = useState(phoneAperture)
  const [validPhone, setValidPhone] = useState(true)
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
  const phoneChanged = onPhoneApertureChange && (!validPhone || phone !== phoneAperture)
  const dirty = language !== choice || draftTheme !== theme || phoneChanged ||
    !sameRange(f, priorityF) || !sameRange(ss, prioritySS) ||
    !sameGear(gear, state.gear)

  const apply = () => {
    changeLanguage(language)
    onThemeChange(draftTheme)
    onPhoneApertureChange?.(phone)
    onApply(f, ss, restoreGear(gear))
  }

  if (panel) return <PresetPanel mode={panel} onLoad={onLoad} onClose={onClose} />

  return (
    <Modal title={t.settingsTitle} onClose={onClose} initialFocus="close">
      <section className={settings.presets} aria-label={t.presets}>
        <div>
          <strong>{t.presets}</strong>
          {activePresetName && <span title={activePresetName}>{activePresetName}</span>}
        </div>
        <button type="button" disabled={dirty} onClick={() => setPanel('save')}>{t.save}</button>
        <button type="button" disabled={dirty || !state.presets.length} onClick={() => setPanel('load')}>{t.load}</button>
      </section>
      {dirty && <p className={modal.hint}>{t.dirty}</p>}
      <div className={modal.body}>
        <fieldset className={styles.modalGroup}>
          <legend className={styles.modalGroupTitle}>{t.gear}</legend>
          <div className={styles.rangeRow}>
            <label className={styles.selectLabel}>
              <span className={styles.selectCaption}>{t.hold}</span>
              <select className={modal.selectInput} value={gear.hold}
                onChange={e => setGear({ ...gear, hold: e.target.value === 'shutter' ? 'shutter' : 'aperture' })}>
                <option value="aperture">{t.aperture}</option>
                <option value="shutter">{t.shutter}</option>
              </select>
            </label>
            <SelectStop label={t.steps} value={gear.divisions}
              options={[{v:3, label:'1/3'}, {v:2, label:'1/2'}, {v:1, label:t.full}]}
              onChange={divisions => setGear(restoreGear({ ...gear, divisions }))} />
          </div>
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
          <p className={modal.hint}>{t.holdHint}</p>
          <label className={styles.toggleLabel}>
            <input type="checkbox" checked={gear.bulb && gear.hold === 'aperture'}
              disabled={gear.hold === 'shutter'} onChange={e => setGear({ ...gear, bulb: e.target.checked })} />
            {t.bulbHint}
          </label>
        </fieldset>
        <fieldset className={styles.modalGroup}>
          <legend className={styles.modalGroupTitle}>{t.filterFilm}</legend>
          <div className={styles.rangeRow}>
            <SelectStop label={t.nd} options={stops} value={gear.nd}
              onChange={nd => setGear({ ...gear, nd })} />
            <SelectStop label={t.latitude} options={stops} value={gear.latitude}
              onChange={latitude => setGear({ ...gear, latitude })} />
          </div>
          <p className={modal.hint}>{t.filmHint}</p>
        </fieldset>

        {onPhoneApertureChange && (
          <fieldset className={styles.modalGroup}>
            <legend className={styles.modalGroupTitle}>{t.phone}</legend>
            <label className={modal.field}>
              {t.phoneAperture}
              <input
                type="number" inputMode="decimal" min="0.7" max="32" step="any"
                defaultValue={phoneAperture} placeholder={t.optional} className={modal.input}
                aria-invalid={!validPhone}
                onChange={({ currentTarget }) => {
                  setValidPhone(currentTarget.validity.valid)
                  setPhone(currentTarget.value ? currentTarget.valueAsNumber : undefined)
                }}
              />
            </label>
            {!validPhone && <p role="alert">{t.invalidPhone}</p>}
            <p className={modal.hint}>{t.phoneHint}</p>
          </fieldset>
        )}
        <div>
          <strong>{t.ranges}</strong>
          <p className={modal.hint}>{t.rangeHint}</p>
        </div>
        {/* F range */}
        <fieldset className={styles.modalGroup}>
          <legend className={styles.modalLegend}>
            <label className={styles.toggleLabel}>
              <input
                type="checkbox"
                checked={fEnabled}
                onChange={(e) => setFEnabled(e.target.checked)}
              />
              {t.aperturePriority}
            </label>
          </legend>
          <div className={styles.rangeRow}>
            <SelectStop
              label={t.min}
              value={fRange[0]}
              options={fOptions}
              formatLegacy={formatAperture}
              onChange={v => setFDraft([v, Math.max(v, fFit[1])])}
              disabled={!fEnabled}
            />
            <SelectStop
              label={t.max}
              value={fRange[1]}
              options={fOptions}
              formatLegacy={formatAperture}
              onChange={v => setFDraft([Math.min(v, fFit[0]), v])}
              disabled={!fEnabled}
            />
          </div>
        </fieldset>

        {/* SS range */}
        <fieldset className={styles.modalGroup}>
          <legend className={styles.modalLegend}>
            <label className={styles.toggleLabel}>
              <input
                type="checkbox"
                checked={ssEnabled}
                onChange={(e) => setSSEnabled(e.target.checked)}
              />
              {t.shutterPriority}
            </label>
          </legend>
          <div className={styles.rangeRow}>
            <SelectStop
              label={t.fastest}
              value={ssRange[0]}
              options={ssOptions}
              formatLegacy={formatShutter}
              onChange={v => setSSDraft([v, Math.max(v, ssFit[1])])}
              disabled={!ssEnabled}
            />
            <SelectStop
              label={t.slowest}
              value={ssRange[1]}
              options={ssOptions}
              formatLegacy={formatShutter}
              onChange={v => setSSDraft([Math.min(v, ssFit[0]), v])}
              disabled={!ssEnabled}
            />
          </div>
        </fieldset>

        <label className={modal.field}>
          {t.language}
          <select className={modal.selectInput} value={language} onChange={e => setLanguage(preference(e.target.value))}>
            <option value="system">{t.automatic}</option>
            {Object.entries(languages).map(([code, { name }]) => (
              <option key={code} value={code} lang={code}>{name}</option>
            ))}
          </select>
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
      </div>
      <footer className={modal.actions}>
        <button type="button" className={modal.action} onClick={onClose}>
          {t.cancelUpper}
        </button>
        <button
          type="button"
          className={modal.primary}
          disabled={!!onPhoneApertureChange && !validPhone}
          onClick={apply}
        >
          {t.applyUpper}
        </button>
      </footer>
    </Modal>
  )
}

interface SelectStopProps {
  label: string
  value: number
  options: { v: number; label: string }[]
  onChange: (v: number) => void
  disabled?: boolean
  formatLegacy?: (v: number) => string
}

function SelectStop({ label, value, options, onChange, disabled, formatLegacy }: SelectStopProps) {
  const { t } = useLocale()
  return (
    <label className={styles.selectLabel}>
      <span className={styles.selectCaption}>{label}</span>
      <select
        className={modal.selectInput}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        disabled={disabled}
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
