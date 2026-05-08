import {
  SignedIn,
  SignedOut,
  SignInButton,
  SignUpButton,
} from '@clerk/clerk-react'
import { type ReactNode } from 'react'

export function AuthGate({ children }: { children: ReactNode }) {
  return (
    <>
      <SignedIn>{children}</SignedIn>
      <SignedOut>
        <div className="mx-auto max-w-2xl rounded-2xl bg-[var(--card)] p-6 ring-1 ring-[var(--border)]">
          <div className="text-xs font-medium tracking-wide text-[var(--muted)]">
            WorkTrack Pro
          </div>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight">
            Sign in to continue
          </h1>
          <p className="mt-2 text-sm text-[var(--muted)]">
            Track your shifts, import history, and see performance analytics.
          </p>
          <div className="mt-5 flex flex-wrap gap-2">
            <SignInButton mode="modal">
              <button className="rounded-lg bg-white/10 px-3 py-2 text-sm font-medium ring-1 ring-[var(--border)] hover:bg-white/20">
                Sign in
              </button>
            </SignInButton>
            <SignUpButton mode="modal">
              <button className="rounded-lg bg-white/5 px-3 py-2 text-sm ring-1 ring-[var(--border)] hover:bg-white/10">
                Create account
              </button>
            </SignUpButton>
          </div>
        </div>
      </SignedOut>
    </>
  )
}

