import { useState, type ReactNode } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import {
  OrganizationSwitcher,
  SignedIn,
  SignedOut,
  SignInButton,
  UserButton,
} from '@clerk/clerk-react'
import { dark } from '@clerk/themes'
import {
  CaretLeft,
  CaretRight,
  ChartLine,
  ClockCounterClockwise,
  Desktop,
  Gear,
  Moon,
  Moped,
  Plus,
  SignIn,
  Sun,
  type Icon,
} from '@phosphor-icons/react'
import { cn } from '../lib/utils'
import { useWorkspace } from '../hooks/useWorkspace'
import { Toaster } from 'sonner'
import { usePageChrome } from './page-chrome-context'
import { useTheme, type ThemeChoice } from './theme-context'

const SIDEBAR_COLLAPSED_KEY = 'deliverylog.sidebar-collapsed'

function readSidebarCollapsed() {
  try {
    return localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === '1'
  } catch {
    return false
  }
}

function persistSidebarCollapsed(collapsed: boolean) {
  try {
    localStorage.setItem(SIDEBAR_COLLAPSED_KEY, collapsed ? '1' : '0')
  } catch {
    // Storage can be unavailable in private mode.
  }
}

const navItems: { to: string; label: string; short: string; icon: Icon }[] = [
  { to: '/dashboard', label: 'Dashboard', short: 'Dashboard', icon: ChartLine },
  { to: '/work-log', label: 'Καταχώρηση', short: 'Βάρδια', icon: Plus },
  { to: '/history', label: 'Ιστορικό', short: 'Ιστορικό', icon: ClockCounterClockwise },
  { to: '/settings', label: 'Ρυθμίσεις', short: 'Ρυθμίσεις', icon: Gear },
]

const pageTitles: Record<string, string> = {
  '/dashboard': 'Dashboard',
  '/work-log': 'Καταχώρηση',
  '/history': 'Ιστορικό',
  '/import': 'Καταχώρηση',
  '/settings': 'Ρυθμίσεις',
}

const themeOptions: { id: ThemeChoice; label: string; icon: Icon }[] = [
  { id: 'light', label: 'Φωτεινό', icon: Sun },
  { id: 'dark', label: 'Σκοτεινό', icon: Moon },
  { id: 'system', label: 'Σύστημα', icon: Desktop },
]

export function AppShell({ children }: { children: ReactNode }) {
  const workspace = useWorkspace()
  const location = useLocation()
  const { choice, resolved, setChoice } = useTheme()
  const { chrome } = usePageChrome()
  const workspaceLabel =
    workspace?.mode === 'org'
      ? 'Org workspace'
      : workspace?.mode === 'personal'
        ? 'Personal workspace'
        : 'Loading'
  const [collapsed, setCollapsed] = useState(readSidebarCollapsed)
  const sidebarToggleLabel = collapsed ? 'Επέκταση πλευρικής' : 'Σύμπτυξη πλευρικής'
  const pageTitle = pageTitles[location.pathname] ?? 'DeliveryLog'
  const clerkAppearance = {
    baseTheme: resolved === 'dark' ? dark : undefined,
    elements: {
      userButtonBox: 'h-7 w-7',
      userButtonTrigger: 'h-7 w-7 p-0',
      userButtonAvatarBox: '!h-7 !w-7',
      userButtonAvatarImage: 'h-full w-full',
    },
  }

  function toggleCollapsed() {
    setCollapsed((current) => {
      const next = !current
      persistSidebarCollapsed(next)
      return next
    })
  }

  function cycleTheme() {
    const order: ThemeChoice[] = ['system', 'light', 'dark']
    const next = order[(order.indexOf(choice) + 1) % order.length]
    if (next) setChoice(next)
  }

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <Toaster
        theme={resolved}
        closeButton
        duration={2800}
        position="bottom-center"
        offset={16}
        mobileOffset={{ bottom: 'calc(4.75rem + env(safe-area-inset-bottom))' }}
      />
      <div className="min-h-screen lg:flex">
        <aside
          id="app-sidebar"
          className={cn(
            'hidden shrink-0 overflow-hidden border-[var(--border-default)] bg-[var(--bg-surface)] transition-[width] duration-200 ease-out motion-reduce:transition-none lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col lg:border-r lg:py-4',
            collapsed ? 'lg:w-[72px]' : 'lg:w-60',
            'lg:px-3',
          )}
        >
          <div className={cn('flex gap-2', collapsed ? 'flex-col items-center' : 'items-center px-1')}>
            <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[var(--bg-subtle)] text-[var(--text-primary)]">
              <Moped weight="regular" size={20} aria-hidden />
            </div>
            <div
              className={cn(
                'truncate text-[15px] font-semibold tracking-tight whitespace-nowrap',
                collapsed ? 'sr-only' : 'min-w-0 flex-1',
              )}
            >
              DeliveryLog
            </div>
            <button
              type="button"
              className="grid h-9 w-9 shrink-0 cursor-pointer place-items-center rounded-xl text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
              aria-controls="app-sidebar"
              aria-expanded={!collapsed}
              aria-label={sidebarToggleLabel}
              title={sidebarToggleLabel}
              onClick={toggleCollapsed}
            >
              {collapsed ? (
                <CaretRight weight="regular" size={18} aria-hidden />
              ) : (
                <CaretLeft weight="regular" size={18} aria-hidden />
              )}
            </button>
          </div>

          <SignedIn>
            <nav aria-label="Primary" className="mt-6 flex flex-col gap-1">
              {navItems.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  title={item.label}
                  className={({ isActive }) =>
                    cn(
                      'flex min-h-11 min-w-0 items-center rounded-xl px-3 text-sm font-medium transition-colors',
                      collapsed ? 'justify-center gap-0' : 'gap-2.5',
                      isActive
                        ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-fg)]'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]',
                    )
                  }
                >
                  {({ isActive }) => (
                    <>
                      <item.icon
                        weight={isActive ? 'fill' : 'regular'}
                        size={18}
                        className="shrink-0"
                        aria-hidden
                      />
                      <span
                        className={cn(
                          'overflow-hidden whitespace-nowrap transition-[max-width,opacity] duration-200 ease-out motion-reduce:transition-none',
                          collapsed ? 'sr-only' : 'max-w-40 opacity-100',
                        )}
                      >
                        {item.label}
                      </span>
                    </>
                  )}
                </NavLink>
              ))}
            </nav>
          </SignedIn>

          <div className={cn('mt-auto border-t border-[var(--border-default)] pt-4', collapsed ? 'px-0' : 'px-1')}>
            {collapsed ? (
              <button
                type="button"
                className="mx-auto grid h-11 w-11 place-items-center rounded-xl text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
                aria-label={`Θέμα: ${themeOptions.find((item) => item.id === choice)?.label ?? choice}`}
                title={themeOptions.find((item) => item.id === choice)?.label}
                onClick={cycleTheme}
              >
                {resolved === 'dark' ? (
                  <Moon weight="regular" size={18} aria-hidden />
                ) : (
                  <Sun weight="regular" size={18} aria-hidden />
                )}
              </button>
            ) : (
              <div className="grid grid-cols-3 gap-1 rounded-xl bg-[var(--bg-subtle)] p-1" role="group" aria-label="Θέμα">
                {themeOptions.map((item) => {
                  const selected = choice === item.id
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-pressed={selected}
                      title={item.label}
                      aria-label={item.label}
                      onClick={() => setChoice(item.id)}
                      className={cn(
                        'grid h-9 place-items-center rounded-[calc(var(--radius-xl)-4px)]',
                        selected
                          ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow)]'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                      )}
                    >
                      <item.icon weight={selected ? 'fill' : 'regular'} size={16} aria-hidden />
                    </button>
                  )
                })}
              </div>
            )}
            <SignedIn>
              <div className={cn('mt-3 px-1 text-xs text-[var(--text-muted)]', collapsed && 'sr-only')}>
                {workspaceLabel}
              </div>
              <div className={cn('mt-2', collapsed && 'hidden')}>
                <OrganizationSwitcher
                  appearance={{
                    ...clerkAppearance,
                    elements: {
                      ...clerkAppearance.elements,
                      rootBox: 'min-w-0 w-full',
                      organizationSwitcherTrigger:
                        'w-full justify-between rounded-xl px-2 py-1.5 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]',
                    },
                  }}
                />
              </div>
            </SignedIn>
            <SignedOut>
              <SignInButton mode="modal">
                <button
                  type="button"
                  title={collapsed ? 'Σύνδεση' : undefined}
                  aria-label={collapsed ? 'Σύνδεση' : undefined}
                  className={cn(
                    'btn-primary mt-3 font-medium',
                    collapsed ? 'mx-auto grid h-11 w-11 place-items-center' : 'w-full px-3 py-2 text-sm',
                  )}
                >
                  {collapsed ? <SignIn weight="regular" size={18} aria-hidden /> : 'Σύνδεση'}
                </button>
              </SignInButton>
            </SignedOut>
          </div>
        </aside>

        <div className="flex w-full min-w-0 flex-1 flex-col lg:w-auto">
          <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-[var(--border-default)] bg-[color-mix(in_oklab,var(--bg-canvas)_88%,transparent)] px-4 backdrop-blur-md lg:h-16 lg:px-6">
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <h1 className="truncate text-xl font-semibold leading-[1.2] tracking-tight lg:text-2xl">
                {pageTitle}
              </h1>
              {chrome.extra ? <div className="hidden min-w-0 items-center lg:flex">{chrome.extra}</div> : null}
            </div>
            <div className="flex h-7 shrink-0 items-center gap-2">
              {chrome.actions ? <div className="hidden h-7 items-center sm:flex">{chrome.actions}</div> : null}
              <button
                type="button"
                className="grid h-11 w-11 place-items-center rounded-xl text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] lg:hidden"
                aria-label={`Θέμα: ${themeOptions.find((item) => item.id === choice)?.label ?? choice}`}
                onClick={cycleTheme}
              >
                {resolved === 'dark' ? (
                  <Moon weight="regular" size={18} aria-hidden />
                ) : (
                  <Sun weight="regular" size={18} aria-hidden />
                )}
              </button>
              <SignedIn>
                <div className="flex h-7 w-7 items-center">
                  <UserButton appearance={clerkAppearance} />
                </div>
              </SignedIn>
              <SignedOut>
                <SignInButton mode="modal">
                  <button className="btn-primary px-3 py-2 text-sm font-medium">Σύνδεση</button>
                </SignInButton>
              </SignedOut>
            </div>
          </header>

          <main className="min-w-0 flex-1 px-4 py-4 pb-[calc(4.5rem+env(safe-area-inset-bottom))] lg:px-6 lg:py-6 lg:pb-6">
            <div className="mx-auto w-full max-w-6xl">{children}</div>
          </main>
        </div>
      </div>

      <SignedIn>
        <nav
          aria-label="Primary"
          className="fixed inset-x-0 bottom-0 z-40 border-t border-[var(--border-default)] bg-[color-mix(in_oklab,var(--bg-surface)_92%,transparent)] backdrop-blur-md lg:hidden"
        >
          <div className="grid min-h-16 grid-cols-4 px-1 pb-[env(safe-area-inset-bottom)]">
            {navItems.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  cn(
                    'flex min-h-11 flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-[10px] font-medium leading-tight',
                    isActive ? 'text-[var(--text-primary)]' : 'text-[var(--text-secondary)]',
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    <item.icon weight={isActive ? 'fill' : 'regular'} size={20} aria-hidden />
                    {item.short}
                  </>
                )}
              </NavLink>
            ))}
          </div>
        </nav>
      </SignedIn>
    </div>
  )
}
