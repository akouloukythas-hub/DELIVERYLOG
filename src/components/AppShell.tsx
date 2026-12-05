import { useState, type ReactNode } from 'react'
import { NavLink } from 'react-router-dom'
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
  Moped,
  Notebook,
  SignIn,
  UploadSimple,
  type Icon,
} from '@phosphor-icons/react'
import { cn } from '../lib/utils'
import { useWorkspace } from '../hooks/useWorkspace'
import { Toaster } from 'sonner'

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

const navItems: { to: string; label: string; icon: Icon }[] = [
  { to: '/dashboard', label: 'Dashboard', icon: ChartLine },
  { to: '/work-log', label: 'Work Log', icon: Notebook },
  { to: '/import', label: 'Import', icon: UploadSimple },
]

const clerkAppearance = {
  baseTheme: dark,
  elements: {
    userButtonAvatarBox: 'h-8 w-8 ring-1 ring-white/10',
  },
}

export function AppShell({ children }: { children: ReactNode }) {
  const workspace = useWorkspace()
  const workspaceLabel =
    workspace?.mode === 'org'
      ? 'Org workspace'
      : workspace?.mode === 'personal'
        ? 'Personal workspace'
        : 'Loading'
  const [collapsed, setCollapsed] = useState(readSidebarCollapsed)
  const sidebarToggleLabel = collapsed ? 'Επέκταση πλευρικής' : 'Σύμπτυξη πλευρικής'

  function toggleCollapsed() {
    setCollapsed((current) => {
      const next = !current
      persistSidebarCollapsed(next)
      return next
    })
  }

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--fg)]">
      <Toaster theme="dark" richColors />
      <div className="min-h-screen md:flex">
        <aside
          id="app-sidebar"
          className={cn(
            'hidden shrink-0 overflow-hidden border-[var(--border)] bg-[color-mix(in_oklab,var(--card)_78%,transparent)] transition-[width] duration-200 ease-out motion-reduce:transition-none md:sticky md:top-0 md:flex md:h-screen md:flex-col md:border-r md:py-5',
            collapsed ? 'md:w-[72px]' : 'md:w-[232px]',
            'md:px-3',
          )}
        >
          <div className={cn('flex gap-2', collapsed ? 'flex-col items-center' : 'items-center px-2')}>
            <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-white/5 text-[var(--brand)]">
              <Moped weight="duotone" size={22} aria-hidden />
            </div>
            <div
              className={cn(
                'truncate text-[15px] font-semibold tracking-tight whitespace-nowrap',
                collapsed ? 'sr-only' : 'min-w-0 flex-1',
              )}
            >
              WorkTrack Pro
            </div>
            <button
              type="button"
              className="grid h-8 w-8 shrink-0 cursor-pointer place-items-center rounded-lg text-[var(--muted)] transition-colors hover:bg-white/5 hover:text-[var(--fg)]"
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
            <nav aria-label="Primary" className="mt-8 flex flex-col gap-1">
              {navItems.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  title={item.label}
                  className={({ isActive }) =>
                    cn(
                      'flex min-w-0 items-center rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                      collapsed ? 'gap-0' : 'gap-2.5',
                      isActive
                        ? 'bg-white/10 text-[var(--fg)]'
                        : 'text-[var(--muted)] hover:bg-white/5 hover:text-[var(--fg)]',
                    )
                  }
                >
                  <item.icon weight="regular" size={18} className="shrink-0" aria-hidden />
                  <span
                    className={cn(
                      'overflow-hidden whitespace-nowrap transition-[max-width,opacity] duration-200 ease-out motion-reduce:transition-none',
                      collapsed ? 'max-w-0 opacity-0' : 'max-w-40 opacity-100',
                    )}
                  >
                    {item.label}
                  </span>
                </NavLink>
              ))}
            </nav>
          </SignedIn>

          <div
            className={cn(
              'mt-auto border-t border-[var(--border)] pt-4',
              collapsed ? 'px-0' : 'px-2',
            )}
          >
            <SignedIn>
              <div className={cn('px-1 text-xs text-[var(--muted2)]', collapsed && 'sr-only')}>
                {workspaceLabel}
              </div>
              <div className={cn('flex items-center gap-2', collapsed ? 'justify-center' : 'mt-3')}>
                {collapsed ? null : (
                  <OrganizationSwitcher
                    appearance={{
                      ...clerkAppearance,
                      elements: {
                        ...clerkAppearance.elements,
                        rootBox: 'min-w-0 flex-1',
                        organizationSwitcherTrigger:
                          'w-full justify-between rounded-lg px-2 py-1.5 text-xs text-[var(--muted)] hover:bg-white/5',
                      },
                    }}
                  />
                )}
                <UserButton appearance={clerkAppearance} />
              </div>
            </SignedIn>
            <SignedOut>
              <SignInButton mode="modal">
                <button
                  type="button"
                  title={collapsed ? 'Sign in' : undefined}
                  aria-label={collapsed ? 'Sign in' : undefined}
                  className={cn(
                    'btn-primary font-medium',
                    collapsed
                      ? 'mx-auto grid h-10 w-10 place-items-center'
                      : 'w-full px-3 py-2 text-sm',
                  )}
                >
                  {collapsed ? <SignIn weight="regular" size={18} aria-hidden /> : 'Sign in'}
                </button>
              </SignInButton>
            </SignedOut>
          </div>
        </aside>

        <div className="flex w-full min-w-0 flex-1 flex-col md:w-auto">
          <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-[var(--border)] bg-[color-mix(in_oklab,var(--bg)_88%,transparent)] px-4 py-3 backdrop-blur-md md:hidden">
            <div className="flex min-w-0 items-center gap-2">
              <Moped weight="duotone" size={20} className="shrink-0 text-[var(--brand)]" aria-hidden />
              <div className="truncate text-sm font-semibold tracking-tight">WorkTrack Pro</div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <SignedIn>
                <OrganizationSwitcher
                  appearance={{
                    ...clerkAppearance,
                    elements: {
                      ...clerkAppearance.elements,
                      rootBox: 'max-w-[9.5rem] min-w-0',
                      organizationSwitcherTrigger:
                        'rounded-lg px-2 py-1.5 text-xs text-[var(--muted)] hover:bg-white/5',
                    },
                  }}
                />
                <UserButton appearance={clerkAppearance} />
              </SignedIn>
              <SignedOut>
                <SignInButton mode="modal">
                  <button className="btn-primary px-3 py-1.5 text-sm font-medium">
                    Sign in
                  </button>
                </SignInButton>
              </SignedOut>
            </div>
          </header>

          <main className="min-w-0 flex-1 px-4 py-5 pb-[calc(4.75rem+env(safe-area-inset-bottom))] md:px-8 md:py-8 md:pb-8">
            <div className="mx-auto w-full max-w-6xl">{children}</div>
          </main>
        </div>
      </div>

      <SignedIn>
        <nav
          aria-label="Primary"
          className="fixed inset-x-0 bottom-0 z-40 border-t border-[var(--border)] bg-[color-mix(in_oklab,var(--bg)_92%,transparent)] backdrop-blur-md md:hidden"
        >
          <div className="grid grid-cols-3 px-1 pt-1 pb-[max(0.4rem,env(safe-area-inset-bottom))]">
            {navItems.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  [
                    'flex flex-col items-center gap-1 rounded-xl px-2 py-1.5 text-[11px] font-medium',
                    isActive ? 'text-[var(--fg)]' : 'text-[var(--muted2)]',
                  ].join(' ')
                }
              >
                {({ isActive }) => (
                  <>
                    <span
                      className={
                        isActive
                          ? 'rounded-full bg-white/10 px-3.5 py-1 text-[var(--brand)]'
                          : 'px-3.5 py-1'
                      }
                    >
                      <item.icon weight="regular" size={22} aria-hidden />
                    </span>
                    {item.label}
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
