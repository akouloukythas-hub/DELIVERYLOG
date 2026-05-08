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
  { to: '/dashboard', label: 'Dashboard' },
  { to: '/work-log', label: 'Work Log' },
  { to: '/import', label: 'Import' },
] as const

export function AppShell({ children }: { children: ReactNode }) {
  const workspace = useWorkspace()

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--fg)]">
      <Toaster theme="dark" richColors />
      <div className="mx-auto max-w-6xl px-4 py-6">
        <header className="mb-6 flex items-center justify-between">
          <div className="flex items-baseline gap-3">
            <div className="h-8 w-8 rounded-lg bg-[var(--card)] shadow-[var(--shadow)] ring-1 ring-[var(--border)]" />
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
                <span className="rounded-md bg-white/5 px-2 py-1 ring-1 ring-[var(--border)]">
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
                      'rounded-lg bg-white/5 ring-1 ring-[var(--border)] hover:bg-white/10',
                  },
                }}
              />
              <UserButton
                appearance={{
                  baseTheme: dark,
                  elements: {
                    userButtonAvatarBox: 'h-8 w-8',
                  },
                }}
              />
            </SignedIn>
            <SignedOut>
              <SignInButton mode="modal">
                <button className="rounded-lg bg-white/5 px-3 py-2 text-sm ring-1 ring-[var(--border)] hover:bg-white/10">
                  Sign in
                </button>
              </SignInButton>
            </SignedOut>
          </div>
        </header>

        <SignedIn>
          <nav className="mb-6 flex gap-2 overflow-auto rounded-xl bg-[var(--card)] p-2 ring-1 ring-[var(--border)] lg:hidden">
            {navItems.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  [
                    'whitespace-nowrap rounded-lg px-3 py-2 text-sm transition',
                    isActive
                      ? 'bg-white/5 text-[var(--fg)]'
                      : 'text-[var(--muted)] hover:bg-white/5 hover:text-[var(--fg)]',
                  ].join(' ')
                }
              >
                {item.label}
              </NavLink>
            ))}
          </nav>
        </SignedIn>

        <div className="grid gap-6 lg:grid-cols-[220px_1fr]">
          <SignedIn>
            <aside className="lg:sticky lg:top-6 lg:self-start">
              <nav className="rounded-xl bg-[var(--card)] p-2 ring-1 ring-[var(--border)]">
                {navItems.map((item) => (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    className={({ isActive }) =>
                      [
                        'block rounded-lg px-3 py-2 text-sm transition',
                        isActive
                          ? 'bg-white/5 text-[var(--fg)]'
                          : 'text-[var(--muted)] hover:bg-white/5 hover:text-[var(--fg)]',
                      ].join(' ')
                    }
                  >
                    {item.label}
                  </NavLink>
                ))}
              </nav>
            </aside>
          </SignedIn>

          <main className="min-w-0">{children}</main>
        </div>
      </div>
    </div>
  )
}

