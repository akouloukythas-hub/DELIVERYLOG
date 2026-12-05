import { createContext, useContext, useMemo, useState, type ReactNode } from 'react'

type Chrome = {
  extra?: ReactNode
  actions?: ReactNode
}

type PageChromeContextValue = {
  chrome: Chrome
  setChrome: (chrome: Chrome) => void
}

const PageChromeContext = createContext<PageChromeContextValue | null>(null)

export function PageChromeProvider({ children }: { children: ReactNode }) {
  const [chrome, setChrome] = useState<Chrome>({})
  const value = useMemo(() => ({ chrome, setChrome }), [chrome])
  return <PageChromeContext.Provider value={value}>{children}</PageChromeContext.Provider>
}

export function usePageChrome() {
  const value = useContext(PageChromeContext)
  if (!value) throw new Error('usePageChrome must be used within PageChromeProvider')
  return value
}
