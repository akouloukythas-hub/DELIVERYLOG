import type * as React from 'react'
import { cn } from 'cn'
import { Switch as SwitchPrimitive } from 'radix-ui'

function Switch({
  className,
  ...props
}: React.ComponentProps<typeof SwitchPrimitive.Root>) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      className={cn(
        'inline-flex h-8 w-[52px] shrink-0 items-center rounded-full border border-[var(--border-default)] bg-[var(--bg-subtle)] p-0.5 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)] data-[state=checked]:border-transparent data-[state=checked]:bg-[var(--accent-primary)]',
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb className="pointer-events-none block size-6 rounded-full bg-[var(--bg-surface)] shadow-[var(--shadow)] transition-transform data-[state=checked]:translate-x-6" />
    </SwitchPrimitive.Root>
  )
}

export { Switch }
