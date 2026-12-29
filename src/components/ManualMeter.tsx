import type { PointerEvent } from 'react'
import { useLocale } from '../i18n/context'
import styles from '../App.module.css'

export function ManualMeter({ value, change, summary, dismiss, setDragging }: {
  value: number
  change: (ev: number) => void
  summary?: string
  dismiss: () => void
  setDragging: (active: boolean) => void
}) {
  const { t } = useLocale()
  const steps = Math.round(value * 3)
  const move = (next: number) => change(Math.max(-12, Math.min(60, next)) / 3)

  function point(event: PointerEvent<SVGSVGElement>) {
    const svg = event.currentTarget
    const transform = svg.getScreenCTM()
    if (!transform) return
    const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(transform.inverse())
    const x = p.x - 170
    const y = 171 - p.y
    // The readout is inside the arc. Don't jump between the ends near its pivot.
    if (Math.hypot(x, y) < 98 || y < 0) return
    move(24 + Math.round(Math.atan2(x, y) * 90 / Math.PI))
  }

  function drag(event: PointerEvent<SVGSVGElement>) {
    if (event.isPrimary && event.currentTarget.hasPointerCapture(event.pointerId)) point(event)
  }

  return (
    <div className={styles.manual}>
      <div className={styles.manualHint} aria-hidden="true"><small>{t.manualHelp}</small></div>
      <svg viewBox="0 0 340 158" role="slider" tabIndex={0} aria-label={t.manualValue}
        aria-description={summary ? t.recallHint : t.manualHelp}
        aria-valuemin={-4} aria-valuemax={20} aria-valuenow={value} aria-valuetext={value.toFixed(1) + ' EV'}
        onPointerDown={event => {
          if (!event.isPrimary || event.button !== 0) return
          setDragging(true)
          event.currentTarget.setPointerCapture(event.pointerId)
          point(event)
        }}
        onLostPointerCapture={() => setDragging(false)}
        onPointerMove={drag}
        onPointerUp={drag}
        onKeyDown={event => {
          const next = { ArrowLeft: steps - 1, ArrowDown: steps - 1, ArrowRight: steps + 1,
            ArrowUp: steps + 1, Home: -12, End: 60, PageUp: steps + 3, PageDown: steps - 3 }[event.key]
          if (next === undefined) return
          event.preventDefault()
          move(next)
        }}>
        <g transform="translate(170 171)">
          {Array.from({ length: 73 }, (_, i) => {
            const angle = (i - 36) * 2
            const major = i % 12 === 0
            return (
              <g key={i} transform={'rotate(' + angle + ')'}>
                <line
                  y1="-163"
                  y2={major ? -144 : i % 3 ? -157 : -151}
                  stroke={i <= steps + 12 ? 'var(--green)' : 'var(--gray-500)'}
                  strokeWidth={major ? 2.5 : 1.4}
                />
                {major && (
                  <text y="-125" textAnchor="middle" fill="currentColor" fontSize="15">
                    {i / 3 - 4}
                  </text>
                )}
              </g>
            )
          })}
          <path
            d="M-4 -140 L0 -168 L4 -140 Z"
            fill="var(--needle)"
            transform={'rotate(' + (value - 8) * 6 + ')'}
          />
        </g>
        <text
          x="170"
          y="91"
          textAnchor="middle"
          fontSize="15"
          letterSpacing="1"
          fill="currentColor"
        >
          EV₁₀₀
        </text>
        <text
          x="170"
          y="141"
          textAnchor="middle"
          fontSize="47"
          fontWeight="600"
          fill="var(--green)"
        >
          {value.toFixed(1)}
        </text>
      </svg>
      <div className={styles.manualHint}><small>{summary ? t.recallHint : t.holdHint}</small></div>
      <div className={styles.adjust}>
        <button
          aria-label={t.decrease}
          disabled={steps <= -12}
          onClick={() => change((steps - 1) / 3)}
        >
          −
        </button>
        {summary ? <button className={styles.recalled} onClick={dismiss}
          aria-label={summary + ', ' + t.release}>{summary} ×</button> : <span>⅓ EV</span>}
        <button
          aria-label={t.increase}
          disabled={steps >= 60}
          onClick={() => change((steps + 1) / 3)}
        >
          +
        </button>
      </div>
    </div>
  )
}
