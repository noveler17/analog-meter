import { useLocale } from '../../i18n/context'
import { useMemo } from 'react'
import { getMainFocalMm } from '../../lib/devices'
import { useAppState } from '../../state/context'
import { FOCAL_ZOOM_MAX, STANDARD_FOCALS } from '../../tokens'
import { ScrollDial } from './ScrollDial'

export function FocalDial() {
  const { t } = useLocale()
  const { device, presets, focalLength35mm, setFocalLength35mm } = useAppState()
  const stops = useMemo(() => {
    const main = getMainFocalMm(device)
    // Keep restored stops in the scale as the dial moves past them.
    const values = [
      main, main * FOCAL_ZOOM_MAX,
      ...STANDARD_FOCALS,
      ...(device?.lenses.map(lens => lens.focalLength35mm) ?? []),
      ...presets.map(preset => preset.focalLength35mm),
      focalLength35mm,
    ]
    return [...new Set(values.filter(mm => mm >= main && mm <= main * FOCAL_ZOOM_MAX))].sort((a, b) => a - b)
  }, [device, presets, focalLength35mm])

  return (
    <ScrollDial
      stops={stops}
      value={focalLength35mm}
      onChange={setFocalLength35mm}
      formatLabel={(mm, active) => active ? mm + 'mm' : String(mm)}
      tick={() => 'minor'}
      cellWidth={48}
      ariaLabel={t.focal}
    />
  )
}
