import { lazy, Suspense, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Info, Languages, LogOut } from 'lucide-react'
import { t, useLang } from '@/i18n'
import { useAuth } from '@/app/auth'
import { date, ROLE_TITLE } from '@/lib/format'
import { ActionSheet } from './ActionSheet'
import { NavBar } from './NavBar'
import { SearchScreen } from './SearchScreen'

const ScanDialog = lazy(() => import('@/features/scan/ScanDialog').then((m) => ({ default: m.ScanDialog })))

const initials = (name: string) =>
  name
    .replace(/\./g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')

/** Phone chrome: iOS nav bar + full-screen search + camera scanner + account action sheet. */
export function MobileChrome() {
  const { me, logout } = useAuth()
  const nav = useNavigate()
  const [lang, setLang] = useLang()
  const [search, setSearch] = useState(false)
  const [scan, setScan] = useState(false)
  const [account, setAccount] = useState(false)

  // screens can open the full-screen search (e.g. the search bar on «Животные»)
  useEffect(() => {
    const open = () => setSearch(true)
    window.addEventListener('boviid:search', open)
    return () => window.removeEventListener('boviid:search', open)
  }, [])

  return (
    <>
      <NavBar
        initials={initials(me.user.full_name)}
        onSearch={() => setSearch(true)}
        onScan={() => setScan(true)}
        onAccount={() => setAccount(true)}
      />
      <SearchScreen open={search} onOpenChange={setSearch} onScan={() => setScan(true)} />
      {scan && (
        <Suspense fallback={null}>
          <ScanDialog open={scan} onOpenChange={setScan} />
        </Suspense>
      )}
      <ActionSheet
        open={account}
        onOpenChange={setAccount}
        title={me.user.full_name}
        message={`${t(ROLE_TITLE[me.user.role])} · ${me.user.login} · ${t('данные на')} ${date(me.as_of_date)}`}
        actions={[
          {
            label: lang === 'kk' ? 'Русский язык' : 'Қазақ тілі',
            icon: Languages,
            onSelect: () => setLang(lang === 'kk' ? 'ru' : 'kk'),
          },
          { label: 'О сервисе', icon: Info, onSelect: () => nav('/') },
          {
            label: 'Выйти',
            icon: LogOut,
            destructive: true,
            onSelect: async () => {
              await logout()
              nav('/login')
            },
          },
        ]}
      />
    </>
  )
}
