export function QueryErrorBanner({
  title,
  message,
}: {
  title: string
  message: string
}) {
  return (
    <div className="rounded-xl bg-[var(--card)] p-4 text-sm text-[var(--muted)] shadow-[var(--shadow)]">
      <div className="font-medium text-[var(--fg)]">{title}</div>
      <div className="mt-1">{message}</div>
    </div>
  )
}
