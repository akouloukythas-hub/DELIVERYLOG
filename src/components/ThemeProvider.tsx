import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { ThemeContext, type ThemeChoice, type ThemeContextValue } from './theme-context'

export type { ThemeChoice }

const STORAGE_KEY = 'deliverylog-theme'

function readChoice(): ThemeChoice {
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    if (stored === 'light' || stored === 'dark' || stored === 'system') return stored
  } catch {
    // Storage can be unavailable in private mode.
  }
  return 'system'
}

function systemIsDark() {
  return window.matchMedia('(prefers-color-scheme: dark)').matches
}

function resolveTheme(choice: ThemeChoice): 'light' | 'dark' {
  if (choice === 'dark') return 'dark'
  if (choice === 'light') return 'light'
  return systemIsDark() ? 'dark' : 'light'
}

function applyTheme(resolved: 'light' | 'dark') {
  document.documentElement.classList.toggle('dark', resolved === 'dark')
  document.documentElement.style.colorScheme = resolved
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [choice, setChoiceState] = useState<ThemeChoice>(readChoice)
  const resolved = resolveTheme(choice)

  useEffect(() => {
    applyTheme(resolved)
    if (choice !== 'system') return
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = () => applyTheme(resolveTheme('system'))
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [choice, resolved])

  const value = useMemo<ThemeContextValue>(
    () => ({
      choice,
      resolved,
      setChoice: (next) => {
        try {
          localStorage.setItem(STORAGE_KEY, next)
        } catch {
          // Ignore storage failures and still apply the choice in memory.
        }
        setChoiceState(next)
      },
    }),
    [choice, resolved],
  )

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}
