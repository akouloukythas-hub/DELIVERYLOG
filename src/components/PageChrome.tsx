import { useMemo, useState, type ReactNode } from 'react'
import { PageChromeContext, type Chrome } from './page-chrome-context'

export function PageChromeProvider({ children }: { children: ReactNode }) {
  const [chrome, setChrome] = useState<Chrome>({})
  const value = useMemo(() => ({ chrome, setChrome }), [chrome])
  return <PageChromeContext.Provider value={value}>{children}</PageChromeContext.Provider>
}
