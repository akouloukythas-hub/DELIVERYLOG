import { Navigate, Route, Routes } from 'react-router-dom'
import { AppShell } from './components/AppShell'
import { AuthGate } from './components/AuthGate'
import { ClearQueryCacheOnAuthChange } from './components/ClearQueryCacheOnAuthChange'
import { FirstLoginSync } from './components/FirstLoginSync'
import { DashboardPage } from './pages/DashboardPage'
import { ImportPage } from './pages/ImportPage'
import { WorkLogPage } from './pages/WorkLogPage'

export default function App() {
  return (
    <AppShell>
      <ClearQueryCacheOnAuthChange />
      <AuthGate>
        <FirstLoginSync />
        <Routes>
          <Route path="/" element={<Navigate to="/dashboard" replace />} />
          <Route path="/dashboard" element={<DashboardPage />} />
          <Route path="/work-log" element={<WorkLogPage />} />
          <Route path="/import" element={<ImportPage />} />
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Routes>
      </AuthGate>
    </AppShell>
  )
}
