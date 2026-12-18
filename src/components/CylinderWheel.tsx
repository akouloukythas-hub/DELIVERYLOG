import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'

const DEFAULT_ROW = 44
const VISIBLE = 5
const SIDE = 2

export type WheelItem = {
  value: string
  label: string
}

function findMatchingIndex(rendered: Array<WheelItem & { key: string }>, targetValue: string) {
  const matches: number[] = []
  rendered.forEach((item, index) => {
    if (item.value === targetValue) matches.push(index)
  })
  if (matches.length === 0) return -1
  return matches[Math.floor(matches.length / 2)] ?? -1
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
  loop = false,
  cssSnap = true,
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
  loop?: boolean
  cssSnap?: boolean
}) {
  const scroller = useRef<HTMLDivElement>(null)
  const settleTimer = useRef(0)
  const valueRef = useRef(value)
  const onChangeRef = useRef(onChange)
  const onPickRef = useRef(onPick)
  const draggingRef = useRef(false)
  const adjustingRef = useRef(false)
  const suppressClick = useRef(false)
  const lastEmittedRef = useRef<string | null>(null)
  const prevLayoutRef = useRef<{ rendered: Array<WheelItem & { key: string }>; row: number; loop: boolean } | null>(
    null,
  )
  const cycle = items.length
  const repeats = loop && cycle > 0 ? 7 : 1
  const middleCycle = Math.floor(repeats / 2)
  const rendered = useMemo(
    () =>
      Array.from({ length: repeats }, (_, copy) =>
        items.map((item) => ({ ...item, key: `${copy}:${item.value}` })),
      ).flat(),
    [items, repeats],
  )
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

  const recenter = useCallback(
    (index: number) => {
      if (!loop || cycle === 0) return Math.max(0, Math.min(rendered.length - 1, index))
      const offset = ((index % cycle) + cycle) % cycle
      return middleCycle * cycle + offset
    },
    [loop, cycle, rendered.length, middleCycle],
  )

  const place = useCallback(
    (index: number, smooth: boolean) => {
      const node = scroller.current
      if (!node || rendered.length === 0) return
      const nearEdge = loop && (index < cycle || index >= rendered.length - cycle)
      const target = nearEdge || !smooth ? recenter(index) : index
      const top = target * row
      const item = rendered[target]
      if (smooth && !nearEdge) {
        node.scrollTo({ top, behavior: 'smooth' })
      } else {
        adjustingRef.current = true
        node.scrollTop = top
        setScrollTop(top)
        adjustingRef.current = false
      }
      if (item && item.value !== valueRef.current) {
        lastEmittedRef.current = item.value
        onChangeRef.current(item.value)
      }
    },
    [rendered, loop, cycle, recenter, row],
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
      const stepped = current + Math.sign(event.deltaY) * Math.max(1, Math.round(notchRows))
      const next = loop ? stepped : Math.max(0, Math.min(rendered.length - 1, stepped))
      window.clearTimeout(settleTimer.current)
      place(next, true)
    }
    node.addEventListener('wheel', onWheel, { passive: false })
    return () => node.removeEventListener('wheel', onWheel)
  }, [rendered.length, notchRows, row, loop, place])

  useLayoutEffect(() => {
    const prevLayout = prevLayoutRef.current
    const layoutChanged =
      !prevLayout ||
      prevLayout.rendered !== rendered ||
      prevLayout.row !== row ||
      prevLayout.loop !== loop
    prevLayoutRef.current = { rendered, row, loop }

    if (!layoutChanged && lastEmittedRef.current === value) {
      lastEmittedRef.current = null
      return
    }
    lastEmittedRef.current = null

    if (draggingRef.current) return
    const node = scroller.current
    if (!node) return
    const index = findMatchingIndex(rendered, value)
    if (index < 0) return
    const current = Math.round(node.scrollTop / row)
    const currentItem = rendered[current]
    const aligned = Math.abs(node.scrollTop - current * row) < 1
    const parked = loop ? current === index : currentItem?.value === value
    if (parked && aligned) return
    adjustingRef.current = true
    node.scrollTop = index * row
    adjustingRef.current = false
  }, [rendered, row, loop, value])

  function selectIndex(index: number) {
    const target = loop ? recenter(index) : Math.max(0, Math.min(rendered.length - 1, index))
    const item = rendered[target]
    if (!item || item.value === valueRef.current) return
    lastEmittedRef.current = item.value
    onChange(item.value)
  }

  function settle() {
    const node = scroller.current
    if (!node || draggingRef.current || adjustingRef.current) return
    const index = Math.round(node.scrollTop / row)
    const target = recenter(index)
    if (target !== index) {
      place(target, false)
      return
    }
    selectIndex(index)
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
      Math.min(rendered.length - 1, state.moved || state.clicked == null ? fromScroll : state.clicked),
    )
    if (state.moved) suppressClick.current = true
    const target = recenter(index)
    if (cssSnap && state.moved && !loop) {
      setSnap(node, true)
      node.scrollTo({ top: target * row, behavior: 'smooth' })
      selectIndex(target)
    } else {
      place(target, false)
    }
    const picked = rendered[target]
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
          if (draggingRef.current || adjustingRef.current) return
          window.clearTimeout(settleTimer.current)
          settleTimer.current = window.setTimeout(settle, 80)
        }}
        className={`relative z-10 h-full overflow-y-auto overscroll-contain select-none [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${
          dragging ? 'cursor-grabbing' : 'cursor-grab'
        } ${!cssSnap || dragging ? 'snap-none' : 'snap-y snap-mandatory'}`}
        style={{
          maskImage: 'linear-gradient(to bottom, transparent, #000 16%, #000 84%, transparent)',
        }}
      >
        <div style={{ height: row * SIDE }} />
        {rendered.map((item, index) => {
          const distance = (index * row - scrollTop) / row
          const angle = Math.max(-50, Math.min(50, distance * 20))
          const opacity = Math.max(0.28, 1 - Math.abs(distance) * 0.26)
          const selected = item.value === value
          return (
            <button
              key={item.key}
              type="button"
              data-wheel-index={index}
              aria-pressed={selected}
              onClick={() => {
                if (suppressClick.current) return
                place(index, !loop)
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
