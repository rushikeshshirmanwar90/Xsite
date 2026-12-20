import { useProjectPartnership } from '@/hooks/useProjectPartnership'
import { isAdmin, isStaff, type StaffUser, useUser } from '@/hooks/useUser'

// Who may see and change work progress: the same people who see Material Used.
export const useCanTrackProgress = (projectId: string) => {
  const { user, loading } = useUser()
  const { myPartner, loading: loadingPartner } = useProjectPartnership(projectId)
  const allowed =
    isAdmin(user) || !!myPartner || (isStaff(user) && !!(user as StaffUser).permissions?.includes('addMaterialUsage'))
  return { allowed, checking: !allowed && (loading || loadingPartner) }
}
