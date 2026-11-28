import { createContext, useContext, useMemo, useState, type ReactNode } from 'react'

/**
 * iOS large-title pattern: the page's big title registers itself here;
 * when it scrolls under the navigation bar, the bar shows a compact title.
 */
interface TitleState {
  title: string | null
  collapsed: boolean
  setTitle: (t: string | null) => void
  setCollapsed: (v: boolean) => void
}

const Ctx = createContext<TitleState>({
  title: null,
  collapsed: false,
  setTitle: () => {},
  setCollapsed: () => {},
})

export function TitleProvider({ children }: { children: ReactNode }) {
  const [title, setTitle] = useState<string | null>(null)
  const [collapsed, setCollapsed] = useState(false)
  const value = useMemo(() => ({ title, collapsed, setTitle, setCollapsed }), [title, collapsed])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export const useNavTitle = () => useContext(Ctx)
