import type { ReactNode } from 'react'
import type { Permission } from '@/api/types'
import { NoAccess } from '@/ui/States'
import { useAuth } from './auth'

/**
 * Hides a route the user has no right to. The server enforces the same rule;
 * on direct URL entry we explain who can open it (spec «Нет прав»).
 */
export function RequirePermission({
  any,
  who,
  children,
}: {
  any: Permission[]
  who: string
  children: ReactNode
}) {
  const { can } = useAuth()
  if (!any.some(can)) return <NoAccess who={who} />
  return <>{children}</>
}
