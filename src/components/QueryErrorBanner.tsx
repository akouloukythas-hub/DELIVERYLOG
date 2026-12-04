export function QueryErrorBanner({
  title,
  message,
}: {
  title: string
  message: string
}) {
  return (
    <div className="rounded-xl bg-[var(--card)] p-4 text-sm text-[var(--muted)] ring-1 ring-[var(--border)]">
      <div className="font-medium text-[var(--fg)]">{title}</div>
      <div className="mt-1">{message}</div>
    </div>
  )
}
