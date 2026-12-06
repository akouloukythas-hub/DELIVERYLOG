import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { addMonths, format, startOfMonth, subMonths } from 'date-fns'
import { el } from 'date-fns/locale'

const ROW = 44
const VISIBLE = 5
const SIDE = 2

export function MonthWheel({
  value,
  onChange,
  onPick,
}: {
  value: string
  onChange: (month: string) => void
  onPick?: (month: string) => void
}) {
  const months = useMemo(() => {
    const start = startOfMonth(subMonths(new Date(), 48))
    return Array.from({ length: 61 }, (_, index) => addMonths(start, index))
  }, [])
  const scroller = useRef<HTMLDivElement>(null)
  const settleTimer = useRef(0)
  const valueRef = useRef(value)
  const onChangeRef = useRef(onChange)
  const onPickRef = useRef(onPick)
  const draggingRef = useRef(false)
  const suppressClick = useRef(false)
  const drag = useRef<{
    pointerId: number
    y: number
    top: number
    moved: boolean
    clicked: number | null
  } | null>(null)
  const stopDrag = useRef<(() => void) | null>(null)
  const [dragging, setDragging] = useState(false)
  const [scrollTop, setScrollTop] = useState(0)

  useEffect(() => {
    valueRef.current = value
    onChangeRef.current = onChange
    onPickRef.current = onPick
  }, [value, onChange, onPick])

  useEffect(
    () => () => {
      window.clearTimeout(settleTimer.current)
      stopDrag.current?.()
    },
    [],
  )

  useEffect(() => {
    const node = scroller.current
    if (!node) return
    let lockedUntil = 0
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      if (draggingRef.current || !event.deltaY) return
      const now = performance.now()
      if (now < lockedUntil) return
      lockedUntil = now + 180
      const current = Math.round(node.scrollTop / ROW)
      const next = Math.max(0, Math.min(months.length - 1, current + Math.sign(event.deltaY)))
      window.clearTimeout(settleTimer.current)
      node.scrollTo({ top: next * ROW, behavior: 'smooth' })
      const monthDate = months[next]
      if (!monthDate) return
      const month = format(monthDate, 'yyyy-MM')
      if (month !== valueRef.current) onChangeRef.current(month)
    }
    node.addEventListener('wheel', onWheel, { passive: false })
    return () => node.removeEventListener('wheel', onWheel)
  }, [months])

  useLayoutEffect(() => {
    const index = months.findIndex((month) => format(month, 'yyyy-MM') === valueRef.current)
    const node = scroller.current
    if (!node || index < 0) return
    node.scrollTop = index * ROW
    setScrollTop(index * ROW)
  }, [months])

  function selectIndex(index: number) {
    const clamped = Math.max(0, Math.min(months.length - 1, index))
    const monthDate = months[clamped]
    if (!monthDate) return
    const next = format(monthDate, 'yyyy-MM')
    if (next !== valueRef.current) onChange(next)
  }

  function settle() {
    const node = scroller.current
    if (!node || draggingRef.current) return
    selectIndex(Math.round(node.scrollTop / ROW))
  }

  function setSnap(node: HTMLDivElement, enabled: boolean) {
    node.classList.toggle('snap-y', enabled)
    node.classList.toggle('snap-mandatory', enabled)
    node.classList.toggle('snap-none', !enabled)
  }

  function finishDrag(pointerId: number) {
    const state = drag.current
    const node = scroller.current
    if (!state || !node || state.pointerId !== pointerId) return
    drag.current = null
    draggingRef.current = false
    setDragging(false)
    if (node.hasPointerCapture(pointerId)) node.releasePointerCapture(pointerId)
    const fromScroll = Math.round(node.scrollTop / ROW)
    const index = Math.max(
      0,
      Math.min(months.length - 1, state.moved || state.clicked == null ? fromScroll : state.clicked),
    )
    if (state.moved) suppressClick.current = true
    setSnap(node, true)
    node.scrollTo({ top: index * ROW, behavior: state.moved ? 'smooth' : 'auto' })
    selectIndex(index)
    const picked = months[index]
    if (!state.moved && state.clicked != null && picked) {
      onPickRef.current?.(format(picked, 'yyyy-MM'))
    }
  }

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || event.pointerType === 'touch') return
    const node = scroller.current
    if (!node || drag.current) return
    const pointerId = event.pointerId
    const clickedRow =
      event.target instanceof Element ? event.target.closest<HTMLElement>('[data-month-index]') : null
    const clicked = clickedRow ? Number(clickedRow.dataset.monthIndex) : null
    const state = {
      pointerId,
      y: event.clientY,
      top: node.scrollTop,
      moved: false,
      clicked: clicked != null && Number.isInteger(clicked) ? clicked : null,
    }
    drag.current = state
    draggingRef.current = true
    setDragging(true)
    window.clearTimeout(settleTimer.current)
    setSnap(node, false)
    try {
      node.setPointerCapture(pointerId)
    } catch {
      // The pointer is still tracked on window if capture is unavailable.
    }

    const onMove = (moveEvent: PointerEvent) => {
      if (moveEvent.pointerId !== pointerId) return
      const delta = moveEvent.clientY - state.y
      if (Math.abs(delta) > 3) state.moved = true
      node.scrollTop = state.top - delta
    }
    const onUp = (upEvent: PointerEvent) => {
      if (upEvent.pointerId !== pointerId) return
      stopDrag.current?.()
      finishDrag(pointerId)
    }
    const stop = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
      if (stopDrag.current === stop) stopDrag.current = null
    }
    stopDrag.current = stop
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
  }

  return (
    <div
      className="relative overflow-hidden bg-[var(--bg-surface)]"
      style={{ height: ROW * VISIBLE, perspective: 900 }}
    >
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-1 top-1/2 z-0 h-11 -translate-y-1/2 bg-[var(--bg-subtle)] ring-1 ring-[var(--border-default)]"
        style={{ borderRadius: 12 }}
      />
      <div
        ref={scroller}
        data-month-wheel=""
        onPointerDown={onPointerDown}
        onClickCapture={(event) => {
          if (!suppressClick.current) return
          suppressClick.current = false
          event.preventDefault()
          event.stopPropagation()
        }}
        onScroll={(event) => {
          setScrollTop(event.currentTarget.scrollTop)
          if (draggingRef.current) return
          window.clearTimeout(settleTimer.current)
          settleTimer.current = window.setTimeout(settle, 80)
        }}
        className={`relative z-10 h-full cursor-grab overflow-y-auto overscroll-contain select-none [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${
          dragging ? 'cursor-grabbing snap-none' : 'snap-y snap-mandatory'
        }`}
        style={{
          maskImage: 'linear-gradient(to bottom, transparent, #000 16%, #000 84%, transparent)',
        }}
      >
        <div style={{ height: ROW * SIDE }} />
        {months.map((month, index) => {
          const distance = (index * ROW - scrollTop) / ROW
          const angle = Math.max(-50, Math.min(50, distance * 20))
          const opacity = Math.max(0.28, 1 - Math.abs(distance) * 0.26)
          const key = format(month, 'yyyy-MM')
          const selected = key === value
          return (
            <button
              key={key}
              type="button"
              data-month-index={index}
              aria-pressed={selected}
              onClick={() => {
                if (suppressClick.current) return
                scroller.current?.scrollTo({ top: index * ROW, behavior: 'smooth' })
                selectIndex(index)
                onPickRef.current?.(key)
              }}
              className={`flex w-full snap-center items-center justify-center ${dragging ? 'cursor-grabbing' : 'cursor-grab'}`}
              style={{ height: ROW }}
            >
              <span
                className={`text-sm capitalize tabular-nums ${
                  selected
                    ? 'font-medium text-[var(--text-primary)]'
                    : 'text-[var(--text-secondary)]'
                }`}
                style={{
                  opacity,
                  transform: `rotateX(${angle}deg)`,
                }}
              >
                {format(month, 'LLLL yyyy', { locale: el })}
              </span>
            </button>
          )
        })}
        <div style={{ height: ROW * SIDE }} />
      </div>
    </div>
  )
}
