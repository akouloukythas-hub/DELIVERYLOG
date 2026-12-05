const SIZE = {
  sm: { whole: 'text-base', fraction: 'text-xs' },
  md: { whole: 'text-xl', fraction: 'text-sm' },
  lg: { whole: 'text-3xl', fraction: 'text-lg' },
} as const

function splitMetric(value: number, decimals: number) {
  const formatted = new Intl.NumberFormat('el-GR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(Math.abs(value))
  const [whole, fraction = ''] = formatted.split(',')
  return { sign: value < 0 ? '−' : '', whole, fraction }
}

export function MetricValue({
  value,
  decimals = 2,
  suffix,
  size = 'md',
}: {
  value: number
  decimals?: number
  suffix?: string
  size?: 'sm' | 'md' | 'lg'
}) {
  const parts = splitMetric(Number.isFinite(value) ? value : 0, decimals)
  const scale = SIZE[size]
  return (
    <span className="tabular-nums">
      <span className={`${scale.whole} font-semibold leading-[1.1] text-[var(--text-primary)]`}>
        {parts.sign}
        {parts.whole}
      </span>
      {decimals > 0 ? (
        <span className={`${scale.fraction} font-medium text-[var(--text-muted)]`}>,{parts.fraction}</span>
      ) : null}
      {suffix ? (
        <span className={`${scale.fraction} font-medium text-[var(--text-muted)]`}> {suffix}</span>
      ) : null}
    </span>
  )
}
