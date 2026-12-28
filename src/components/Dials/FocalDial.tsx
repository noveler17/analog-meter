import { useLocale } from '../../i18n/context'
import { useMemo } from 'react'
import { getMainFocalMm } from '../../lib/devices'
import { useAppState } from '../../state/context'
import { FOCAL_ZOOM_MAX, STANDARD_FOCALS } from '../../tokens'
import { ScrollDial } from './ScrollDial'

export function FocalDial({ minimum, mm, onChange }: { minimum: number; mm: number; onChange?: (mm: number) => void }) {
  const { t } = useLocale()
  const { device, presets, focalLength35mm, setFocalLength35mm } = useAppState()
  const stops = useMemo(() => {
    const main = getMainFocalMm(device)
    // Keep restored stops in the scale as the dial moves past them.
    const values = [
      minimum, Math.max(minimum, main * FOCAL_ZOOM_MAX),
      ...STANDARD_FOCALS,
      ...(device?.lenses.map(lens => lens.focalLength35mm) ?? []),
      ...presets.map(preset => preset.focalLength35mm),
      focalLength35mm,
    ]
    return [...new Set(values.filter(mm => mm >= minimum && mm <= Math.max(minimum, main * FOCAL_ZOOM_MAX)))].sort((a, b) => a - b)
  }, [device, presets, focalLength35mm, minimum])

  return (
    <ScrollDial
      stops={stops}
      value={mm}
      onChange={onChange ?? setFocalLength35mm}
      formatLabel={(mm, active) => active ? '≈' + mm + 'mm' : String(mm)}
      tick={() => 'minor'}
      cellWidth={48}
      ariaLabel={t.focal}
    />
  )
}
