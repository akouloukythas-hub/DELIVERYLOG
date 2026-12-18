import { lazy, Suspense } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { AppShell } from './components/AppShell'
import { AuthGate } from './components/AuthGate'
import { ClearQueryCacheOnAuthChange } from './components/ClearQueryCacheOnAuthChange'
import { FirstLoginSync } from './components/FirstLoginSync'
import { PageChromeProvider } from './components/PageChrome'
import { SupabaseProvider } from './components/SupabaseProvider'
import { ThemeProvider } from './components/ThemeProvider'

const DashboardPage = lazy(() =>
  import('./pages/DashboardPage').then((module) => ({ default: module.DashboardPage })),
)
const WorkLogPage = lazy(() =>
  import('./pages/WorkLogPage').then((module) => ({ default: module.WorkLogPage })),
)
const HistoryPage = lazy(() =>
  import('./pages/HistoryPage').then((module) => ({ default: module.HistoryPage })),
)
const SettingsPage = lazy(() =>
  import('./pages/SettingsPage').then((module) => ({ default: module.SettingsPage })),
)

function PageFallback() {
  return (
    <div
      className="app-card h-40 animate-pulse bg-[var(--bg-subtle)]"
      role="status"
      aria-label="Φόρτωση"
    />
  )
}

export default function App() {
  return (
    <ThemeProvider>
      <SupabaseProvider>
        <PageChromeProvider>
          <AppShell>
            <ClearQueryCacheOnAuthChange />
            <AuthGate>
              <FirstLoginSync />
              <Suspense fallback={<PageFallback />}>
                <Routes>
                  <Route path="/" element={<Navigate to="/dashboard" replace />} />
                  <Route path="/dashboard" element={<DashboardPage />} />
                  <Route path="/work-log" element={<WorkLogPage />} />
                  <Route path="/history" element={<HistoryPage />} />
                  <Route path="/import" element={<Navigate to="/work-log?tab=import" replace />} />
                  <Route path="/settings" element={<SettingsPage />} />
                  <Route path="*" element={<Navigate to="/dashboard" replace />} />
                </Routes>
              </Suspense>
            </AuthGate>
          </AppShell>
        </PageChromeProvider>
      </SupabaseProvider>
    </ThemeProvider>
  )
}
