import { Navigate, Route, Routes } from 'react-router-dom'
import { AppShell } from './components/AppShell'
import { AuthGate } from './components/AuthGate'
import { ClearQueryCacheOnAuthChange } from './components/ClearQueryCacheOnAuthChange'
import { FirstLoginSync } from './components/FirstLoginSync'
import { PageChromeProvider } from './components/PageChrome'
import { ThemeProvider } from './components/ThemeProvider'
import { DashboardPage } from './pages/DashboardPage'
import { HistoryPage } from './pages/HistoryPage'
import { ImportPage } from './pages/ImportPage'
import { SettingsPage } from './pages/SettingsPage'
import { WorkLogPage } from './pages/WorkLogPage'

export default function App() {
  return (
    <ThemeProvider>
      <PageChromeProvider>
        <AppShell>
          <ClearQueryCacheOnAuthChange />
          <AuthGate>
            <FirstLoginSync />
            <Routes>
              <Route path="/" element={<Navigate to="/dashboard" replace />} />
              <Route path="/dashboard" element={<DashboardPage />} />
              <Route path="/work-log" element={<WorkLogPage />} />
              <Route path="/history" element={<HistoryPage />} />
              <Route path="/import" element={<ImportPage />} />
              <Route path="/settings" element={<SettingsPage />} />
              <Route path="*" element={<Navigate to="/dashboard" replace />} />
            </Routes>
          </AuthGate>
        </AppShell>
      </PageChromeProvider>
    </ThemeProvider>
  )
}
