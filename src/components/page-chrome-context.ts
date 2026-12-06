import { createContext, useContext, type ReactNode } from 'react'

export type Chrome = {
  extra?: ReactNode
  actions?: ReactNode
}

export type PageChromeContextValue = {
  chrome: Chrome
  setChrome: (chrome: Chrome) => void
}

export const PageChromeContext = createContext<PageChromeContextValue | null>(null)

export function usePageChrome() {
  const value = useContext(PageChromeContext)
  if (!value) throw new Error('usePageChrome must be used within PageChromeProvider')
  return value
}
