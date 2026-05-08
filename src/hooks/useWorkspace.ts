import { useOrganization, useUser } from '@clerk/clerk-react'

export type ActiveWorkspace =
  | { mode: 'personal'; clerkOrgId: null; clerkUserId: string }
  | { mode: 'org'; clerkOrgId: string; clerkUserId: string }

export function useWorkspace(): ActiveWorkspace | null {
  const { user, isLoaded: userLoaded } = useUser()
  const { organization, isLoaded: orgLoaded } = useOrganization()

  if (!userLoaded || !orgLoaded) return null
  if (!user) return null

  const clerkUserId = user.id

  if (organization?.id) {
    return { mode: 'org', clerkOrgId: organization.id, clerkUserId }
  }

  return { mode: 'personal', clerkOrgId: null, clerkUserId }
}

