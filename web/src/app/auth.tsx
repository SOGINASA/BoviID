import { createContext, useContext, useMemo, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { api } from '@/api/client'
import { keys, useMe } from '@/api/queries'
import type { Me, Permission } from '@/api/types'

interface Auth {
  me: Me
  can: (p: Permission) => boolean
  logout: () => Promise<void>
}

const Ctx = createContext<Auth | null>(null)

export function useAuth(): Auth {
  const a = useContext(Ctx)
  if (!a) throw new Error('useAuth outside AuthProvider')
  return a
}

/** Start screen of a role: the manager looks at the herd, everyone else at today's work. */
export const homeOf = (role: string) => (role === 'manager' ? '/herd' : '/today')

export function useLogin() {
  const qc = useQueryClient()
  return async (login: string, password: string) => {
    const me = await api.post<Me>('/auth/login', { login, password })
    qc.clear()
    qc.setQueryData(keys.me, me)
    return me
  }
}

export function AuthProvider({ me, children }: { me: Me; children: ReactNode }) {
  const qc = useQueryClient()
  const value = useMemo<Auth>(
    () => ({
      me,
      can: (p) => me.permissions.includes(p),
      logout: async () => {
        await api.post('/auth/logout').catch(() => undefined)
        qc.setQueryData(keys.me, null)
        qc.clear()
      },
    }),
    [me, qc],
  )
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export { useMe }
