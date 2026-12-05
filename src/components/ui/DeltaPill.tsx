export function DeltaPill({
  value,
  invertPolarity = false,
  label,
  pending = false,
}: {
  value: number | null
  invertPolarity?: boolean
  label?: string
  pending?: boolean
}) {
  if (pending) {
    return (
      <span className="inline-flex items-center gap-1.5">
        <span className="rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-xs font-medium text-[var(--text-muted)]">
          …
        </span>
        {label ? <span className="text-[11px] text-[var(--text-muted)]">{label}</span> : null}
      </span>
    )
  }

  if (value == null) {
    return (
      <span className="inline-flex items-center gap-1.5">
        <span className="rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-xs font-medium text-[var(--text-muted)]">
          —
        </span>
        {label ? <span className="text-[11px] text-[var(--text-muted)]">{label}</span> : null}
      </span>
    )
  }

  const rising = value > 0
  const favorable = value === 0 ? null : invertPolarity ? !rising : rising
  const tone =
    favorable == null
      ? 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
      : favorable
        ? 'bg-[var(--positive-bg)] text-[var(--positive)]'
        : 'bg-[var(--negative-bg)] text-[var(--negative)]'
  const formatted = new Intl.NumberFormat('el-GR', {
    maximumFractionDigits: 1,
    signDisplay: 'exceptZero',
  }).format(value)
  const arrow = value === 0 ? '' : rising ? '↗ ' : '↘ '

  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={`rounded-full px-2 py-0.5 text-xs font-medium tabular-nums ${tone}`}>
        {arrow}
        {formatted}%
      </span>
      {label ? <span className="text-[11px] text-[var(--text-muted)]">{label}</span> : null}
    </span>
  )
}
