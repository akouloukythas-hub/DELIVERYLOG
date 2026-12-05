import type { ReactNode } from 'react'

export function Numeric({
  children,
  className,
}: {
  children: ReactNode
  className?: string
}) {
  return (
    <span className={className ? `tabular-nums ${className}` : 'tabular-nums'}>
      {children}
    </span>
  )
}
