import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'

const DEFAULT_ROW = 44
const VISIBLE = 5
const SIDE = 2

export type WheelItem = {
  value: string
  label: string
}

export function CylinderWheel({
  items,
  value,
  onChange,
  onPick,
  ariaLabel,
  itemClassName,
  row = DEFAULT_ROW,
  showBand = true,
  notchRows = 1,
}: {
  items: WheelItem[]
  value: string
  onChange: (value: string) => void
  onPick?: (value: string) => void
  ariaLabel: string
  itemClassName?: string
  row?: number
  showBand?: boolean
  notchRows?: number
}) {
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
      const current = Math.round(node.scrollTop / row)
      const next = Math.max(0, Math.min(items.length - 1, current + Math.sign(event.deltaY) * notchRows))
      window.clearTimeout(settleTimer.current)
      node.scrollTo({ top: next * row, behavior: 'smooth' })
      const item = items[next]
      if (!item || item.value === valueRef.current) return
      onChangeRef.current(item.value)
    }
    node.addEventListener('wheel', onWheel, { passive: false })
    return () => node.removeEventListener('wheel', onWheel)
  }, [items, notchRows, row])

  useLayoutEffect(() => {
    const index = items.findIndex((item) => item.value === valueRef.current)
    const node = scroller.current
    if (!node || index < 0) return
    node.scrollTop = index * row
    setScrollTop(index * row)
  }, [items, row])

  function selectIndex(index: number) {
    const clamped = Math.max(0, Math.min(items.length - 1, index))
    const item = items[clamped]
    if (!item || item.value === valueRef.current) return
    onChange(item.value)
  }

  function settle() {
    const node = scroller.current
    if (!node || draggingRef.current) return
    selectIndex(Math.round(node.scrollTop / row))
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
    const fromScroll = Math.round(node.scrollTop / row)
    const index = Math.max(
      0,
      Math.min(items.length - 1, state.moved || state.clicked == null ? fromScroll : state.clicked),
    )
    if (state.moved) suppressClick.current = true
    setSnap(node, true)
    node.scrollTo({ top: index * row, behavior: state.moved ? 'smooth' : 'auto' })
    selectIndex(index)
    const picked = items[index]
    if (!state.moved && state.clicked != null && picked) onPickRef.current?.(picked.value)
  }

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || event.pointerType === 'touch') return
    const node = scroller.current
    if (!node || drag.current) return
    const pointerId = event.pointerId
    const clickedRow =
      event.target instanceof Element ? event.target.closest<HTMLElement>('[data-wheel-index]') : null
    const clicked = clickedRow ? Number(clickedRow.dataset.wheelIndex) : null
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
      className={`relative overflow-hidden ${showBand ? 'bg-[var(--bg-surface)]' : 'bg-transparent'}`}
      style={{ height: row * VISIBLE, perspective: 900 }}
    >
      {showBand ? (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-1 top-1/2 z-0 -translate-y-1/2 bg-[var(--bg-subtle)] ring-1 ring-[var(--border-default)]"
          style={{ height: row, borderRadius: 12 }}
        />
      ) : null}
      <div
        ref={scroller}
        aria-label={ariaLabel}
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
        <div style={{ height: row * SIDE }} />
        {items.map((item, index) => {
          const distance = (index * row - scrollTop) / row
          const angle = Math.max(-50, Math.min(50, distance * 20))
          const opacity = Math.max(0.28, 1 - Math.abs(distance) * 0.26)
          const selected = item.value === value
          return (
            <button
              key={item.value}
              type="button"
              data-wheel-index={index}
              aria-pressed={selected}
              onClick={() => {
                if (suppressClick.current) return
                scroller.current?.scrollTo({ top: index * row, behavior: 'smooth' })
                selectIndex(index)
                onPickRef.current?.(item.value)
              }}
              className={`flex w-full snap-center items-center justify-center ${dragging ? 'cursor-grabbing' : 'cursor-grab'}`}
              style={{ height: row }}
            >
              <span
                className={`text-sm tabular-nums ${itemClassName ?? ''} ${
                  selected ? 'font-medium text-[var(--text-primary)]' : 'text-[var(--text-secondary)]'
                }`}
                style={{
                  opacity,
                  transform: `rotateX(${angle}deg)`,
                }}
              >
                {item.label}
              </span>
            </button>
          )
        })}
        <div style={{ height: row * SIDE }} />
      </div>
    </div>
  )
}
