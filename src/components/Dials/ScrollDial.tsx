// AnalogMeter — ScrollDial: 횡스크롤 + 1/3 스탑 스냅 다이얼.
// ISO/EC/Focal 다이얼이 모두 이 컴포넌트를 래핑한다.

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
} from 'react'
import styles from './Dials.module.css'

export interface ScrollDialProps<T extends number> {
  stops: readonly T[]
  value: T
  onChange: (v: T) => void
  formatLabel: (v: T) => string
  /** 다이얼 좌측에 표시할 라벨 (ex: 'ISO'). */
  caption?: string
  /** 한 셀 너비 (px). 기본 56. 44 이상 권장. */
  cellWidth?: number
  /** ARIA 라벨. */
  ariaLabel?: string
}

/**
 * 핵심 동작:
 *  - 컨테이너 양 옆에 padding 을 두어, 선택된 셀이 정확히 중앙에 오게 한다.
 *  - scroll-snap-type: x mandatory + scroll-snap-align: center 로 스냅.
 *  - onScroll 에서 가장 가까운 인덱스를 계산해 onChange 호출.
 *  - value prop 변경 시 외부에서 강제로 스크롤 위치를 동기화.
 */
export function ScrollDial<T extends number>({
  stops,
  value,
  onChange,
  formatLabel,
  caption,
  cellWidth = 56,
  ariaLabel,
}: ScrollDialProps<T>) {
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const rafHandle = useRef<number | null>(null)

  const currentIndex = useMemo(() => {
    // 정확 일치 우선. 실패 시 가장 가까운 값으로 fallback.
    const exact = stops.indexOf(value)
    if (exact >= 0) return exact
    let best = 0
    let bestDist = Math.abs(Number(value) - Number(stops[0]))
    for (let i = 1; i < stops.length; i++) {
      const d = Math.abs(Number(value) - Number(stops[i]))
      if (d < bestDist) {
        best = i
        bestDist = d
      }
    }
    return best
  }, [stops, value])

  // 여백은 CSS로 동기 계산한다. 회전 중에도 한 스톱의 스크롤 거리는 일정하다.
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const target = currentIndex * cellWidth
    if (Math.round(el.scrollLeft / cellWidth) !== currentIndex) el.scrollLeft = target
  }, [currentIndex, cellWidth])

  const handleScroll = useCallback(() => {
    const el = scrollRef.current
    if (!el) return
    if (rafHandle.current !== null) cancelAnimationFrame(rafHandle.current)
    rafHandle.current = requestAnimationFrame(() => {
      const idx = Math.round(el.scrollLeft / cellWidth)
      const clamped = Math.max(0, Math.min(stops.length - 1, idx))
      if (stops[clamped] !== value) onChange(stops[clamped])
    })
  }, [cellWidth, onChange, stops, value])

  useEffect(() => {
    return () => {
      if (rafHandle.current !== null) cancelAnimationFrame(rafHandle.current)
    }
  }, [])

  const spacer = <div aria-hidden="true" style={{ flex: `0 0 max(0px, 50% - ${cellWidth / 2}px)` }} />

  return (
    <div className={styles.dialWrapper}>
      {caption && <div className={styles.dialCaption}>{caption}</div>}
      <div
        ref={scrollRef}
        className={styles.dialScroll}
        onScroll={handleScroll}
        role="slider"
        aria-label={ariaLabel}
        aria-valuetext={formatLabel(value)}
        onKeyDown={(event) => {
          const direction = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[event.key]
          if (!direction) return
          event.preventDefault()
          onChange(stops[currentIndex + direction] ?? value)
        }}
        aria-valuemin={Number(stops[0])}
        aria-valuemax={Number(stops[stops.length - 1])}
        aria-valuenow={Number(value)}
        tabIndex={0}
      >
        {spacer}
        {stops.map((stop, idx) => {
          const active = idx === currentIndex
          return (
            <button
              key={`${idx}-${stop}`}
              type="button"
              className={`${styles.dialItem} ${active ? styles.dialItemActive : ''}`}
              style={{ minWidth: cellWidth, width: cellWidth }}
              onClick={() => onChange(stop)}
              tabIndex={-1}
              aria-pressed={active}
            >
              {formatLabel(stop)}
            </button>
          )
        })}
        {spacer}
      </div>
      {/* 중앙 인디케이터 (캐럿). */}
      <div className={styles.dialCarat} aria-hidden="true" />
    </div>
  )
}
