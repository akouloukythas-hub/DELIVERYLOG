import { type ReactNode } from 'react'
import { NavLink } from 'react-router-dom'
import {
  OrganizationSwitcher,
  SignedIn,
  SignedOut,
  SignInButton,
  UserButton,
} from '@clerk/clerk-react'
import { dark } from '@clerk/themes'
import { useWorkspace } from '../hooks/useWorkspace'
import { Toaster } from 'sonner'

const navItems = [
  { to: '/dashboard', label: 'Dashboard', icon: '📊' },
  { to: '/work-log', label: 'Work Log', icon: '🧾' },
  { to: '/import', label: 'Import', icon: '⬆️' },
] as const

export function AppShell({ children }: { children: ReactNode }) {
  const workspace = useWorkspace()

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--fg)]">
      <Toaster theme="dark" richColors />
      <div className="mx-auto max-w-6xl px-4 py-5 sm:py-6">
        <header className="mb-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="grid h-10 w-10 place-items-center rounded-2xl bg-gradient-to-br from-fuchsia-400 to-indigo-500 text-lg shadow-[rgba(124,58,237,0.35)_0_16px_36px_-18px] ring-1 ring-white/20">
              🚚
            </div>
            <div>
              <div className="text-sm font-medium tracking-wide text-[var(--muted)]">
                WorkTrack Pro
              </div>
              <div className="text-lg font-semibold leading-tight">
                Gig Delivery Analytics
              </div>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <SignedIn>
              <div className="hidden items-center gap-2 text-xs text-[var(--muted2)] sm:flex">
                <span className="rounded-full bg-white/5 px-3 py-1.5 ring-1 ring-[var(--border)]">
                  {workspace?.mode === 'org'
                    ? 'Org workspace'
                    : workspace?.mode === 'personal'
                      ? 'Personal workspace'
                      : 'Loading'}
                </span>
              </div>
              <OrganizationSwitcher
                appearance={{
                  baseTheme: dark,
                  elements: {
                    rootBox: 'hidden md:block',
                    organizationSwitcherTrigger:
                      'rounded-xl bg-white/5 ring-1 ring-[var(--border)] hover:bg-white/10',
                  },
                }}
              />
              <UserButton
                appearance={{
                  baseTheme: dark,
                  elements: {
                    userButtonAvatarBox: 'h-9 w-9 ring-1 ring-white/15',
                  },
                }}
              />
            </SignedIn>
            <SignedOut>
              <SignInButton mode="modal">
                <button className="btn-primary px-4 py-2 text-sm font-medium disabled:opacity-60">
                  Sign in
                </button>
              </SignInButton>
            </SignedOut>
          </div>
        </header>

        <SignedIn>
          <nav className="app-card mb-6 flex gap-2 overflow-auto p-2 lg:hidden">
            {navItems.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  [
                    'flex min-w-fit items-center gap-2 rounded-xl px-3 py-2 text-sm transition',
                    isActive
                      ? 'bg-white/10 text-[var(--fg)] shadow-inner ring-1 ring-white/10'
                      : 'text-[var(--muted)] hover:bg-white/5 hover:text-[var(--fg)]',
                  ].join(' ')
                }
              >
                <span aria-hidden>{item.icon}</span>
                {item.label}
              </NavLink>
            ))}
          </nav>
        </SignedIn>

        <div className="grid gap-6 lg:grid-cols-[220px_1fr]">
          <SignedIn>
            <aside className="hidden lg:block lg:sticky lg:top-6 lg:self-start">
              <nav className="app-card p-2">
                {navItems.map((item) => (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    className={({ isActive }) =>
                      [
                        'flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition',
                        isActive
                          ? 'bg-white/10 text-[var(--fg)] ring-1 ring-white/10 before:h-5 before:w-1 before:rounded-full before:bg-[var(--brand)]'
                          : 'text-[var(--muted)] hover:bg-white/5 hover:text-[var(--fg)] before:h-5 before:w-1 before:rounded-full before:bg-transparent',
                      ].join(' ')
                    }
                  >
                    <span aria-hidden>{item.icon}</span>
                    {item.label}
                  </NavLink>
                ))}
              </nav>
            </aside>
          </SignedIn>

          <main className="min-w-0 pb-20 lg:pb-0">{children}</main>
        </div>
      </div>
    </div>
  )
}
