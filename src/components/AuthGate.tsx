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
        <div className="mx-auto max-w-2xl rounded-2xl bg-[var(--card)] p-6 shadow-[var(--shadow)]">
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
              <button className="btn-primary px-3 py-2 text-sm font-medium">
                Sign in
              </button>
            </SignInButton>
            <SignUpButton mode="modal">
              <button className="btn-secondary px-3 py-2 text-sm">
                Create account
              </button>
            </SignUpButton>
          </div>
        </div>
      </SignedOut>
    </>
  )
}

