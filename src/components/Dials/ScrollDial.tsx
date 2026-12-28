// AnalogMeter — ScrollDial: 횡스크롤 + 1/3 스탑 스냅 다이얼.
// ISO/EC/Focal 다이얼이 모두 이 컴포넌트를 래핑한다.

import { type CSSProperties, type ReactNode, useCallback, useLayoutEffect, useMemo, useRef } from 'react'
import styles from './Dials.module.css'

export interface ScrollDialProps<T extends number> {
  stops: readonly T[]
  value: T
  onChange: (v: T) => void
  formatLabel: (v: T, active: boolean) => string
  tick?: (v: T) => 'major' | 'minor'
  /** 다이얼 좌측에 표시할 라벨 (ex: 'ISO'). */
  caption?: ReactNode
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
  tick,
  caption,
  cellWidth = 56,
  ariaLabel,
}: ScrollDialProps<T>) {
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const scrollingTo = useRef<number | null>(null)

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

  // 외부 value 변경 시 스크롤 위치 동기화.
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el) return
    el.style.setProperty('--position', String(scrollingTo.current === currentIndex ? el.scrollLeft / cellWidth : currentIndex))
    // A parent dialog opens in its layout effect after child effects have run.
    if (!el.clientWidth) {
      queueMicrotask(() => {
        if (el.isConnected) el.scrollLeft = currentIndex * cellWidth
      })
    } else if (scrollingTo.current !== currentIndex) {
      el.scrollLeft = currentIndex * cellWidth
    }
    scrollingTo.current = null
  }, [currentIndex, cellWidth])

  const handleScroll = useCallback(() => {
    const el = scrollRef.current
    if (!el) return
    const position = el.scrollLeft / cellWidth
    el.style.setProperty('--position', String(position))
    const index = Math.max(0, Math.min(stops.length - 1, Math.round(position)))
    if (index !== currentIndex) {
      scrollingTo.current = index
      onChange(stops[index])
    }
  }, [cellWidth, currentIndex, onChange, stops])

  return (
    <div className={styles.dialWrapper}>
      {caption && <div className={styles.dialCaption}>{caption}</div>}
      <div className={styles.track}>
        <div
          ref={scrollRef}
          className={styles.dialScroll}
          onScroll={handleScroll}
          role="slider"
          aria-label={ariaLabel}
          aria-valuetext={formatLabel(value, true)}
          onKeyDown={(event) => {
            const keys: Record<string, number> = {
              ArrowLeft: currentIndex - 1,
              ArrowDown: currentIndex - 1,
              ArrowRight: currentIndex + 1,
              ArrowUp: currentIndex + 1,
              Home: 0,
              End: stops.length - 1,
            }
            if (!Object.keys(keys).includes(event.key)) return
            event.preventDefault()
            onChange(stops[Math.max(0, Math.min(stops.length - 1, keys[event.key]))])
          }}
          aria-valuemin={Number(stops[0])}
          aria-valuemax={Number(stops[stops.length - 1])}
          aria-valuenow={Number(value)}
          tabIndex={0}
        >
          <Spacer cellWidth={cellWidth} />
          {stops.map((stop, idx) => {
            const active = idx === currentIndex
            return (
              <button
                key={`${idx}-${stop}`}
                type="button"
                tabIndex={-1}
                className={`${styles.dialItem} ${active ? styles.dialItemActive : ''}`}
                style={{ width: cellWidth, '--index': idx } as CSSProperties}
                aria-label={formatLabel(stop, true)}
                onClick={() => scrollRef.current?.scrollTo({
                  left: idx * cellWidth,
                  behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
                })}
                aria-pressed={active}
              >
                <span data-tick={tick?.(stop)}>{formatLabel(stop, active)}</span>
              </button>
            )
          })}
          <Spacer cellWidth={cellWidth} />
        </div>
        <div className={styles.dialCarat} aria-hidden="true" />
      </div>
    </div>
  )
}

/**
 * 스크롤 컨테이너 양옆에 두는 빈 공간.
 * 컨테이너 너비 - cellWidth 의 절반 만큼 채워서 첫 셀이 중앙에 올 수 있게 한다.
 */
function Spacer({ cellWidth }: { cellWidth: number }) {
  return <div aria-hidden="true" style={{ flex: '0 0 calc(50% - ' + cellWidth / 2 + 'px)' }} />
}
