import { useState, type FormEvent } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { ArrowLeft, ArrowRight, ClipboardList, Milk, Stethoscope, Users } from 'lucide-react'
import { ApiError } from '@/api/client'
import { useDemoAccounts, useMe } from '@/api/queries'
import type { Role } from '@/api/types'
import { useLogin } from '@/app/auth'
import { Button } from '@/ui/Button'
import { Field, Input } from '@/ui/Field'
import { Logo, OrnamentBand, Rosette } from '@/ui/brand'
import { ROLE_TITLE } from '@/lib/format'

const WHAT_YOU_SEE: Record<Role, string> = {
  zootech: 'Реестр, осеменения и УЗИ, отёлы, импорт и разбор записей',
  vet: 'Лечение, ветмероприятия на группу, разбор ветжурнала',
  operator: 'Список «молоко не сдавать», отёлы и переводы — без осеменений',
  manager: 'Картина стада, выбытие, пользователи и журнал изменений',
  admin: 'Служебная роль развёртывания',
}
const ROLE_ICON = { zootech: ClipboardList, vet: Stethoscope, operator: Milk, manager: Users, admin: Users }

export default function LoginPage() {
  const me = useMe()
  const loc = useLocation()
  const nav = useNavigate()
  const login = useLogin()
  const demo = useDemoAccounts()
  const [form, setForm] = useState({ login: '', password: '' })
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState<string | null>(null)
  const from = (loc.state as { from?: string } | null)?.from ?? '/today'

  if (me.data && !pending) return <Navigate to={from} replace />

  async function enter(l: string, p: string, key: string) {
    setError(null)
    setPending(key)
    try {
      await login(l, p)
      nav(from, { replace: true })
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Не удалось войти. Повторите попытку.')
      setPending(null)
    }
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!form.login || !form.password) return setError('Введите логин и пароль')
    enter(form.login, form.password, 'form')
  }

  return (
    <div className="relative min-h-screen overflow-hidden bg-bg">
      <Rosette
        className="pointer-events-none absolute -left-24 -top-24 h-80 w-80 text-gold-soft"
        strokeWidth={2.6}
      />
      <Rosette
        className="pointer-events-none absolute -bottom-28 -right-28 h-96 w-96 text-accent-soft"
        strokeWidth={2.6}
      />
      <div className="relative mx-auto grid min-h-screen max-w-[1120px] grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] items-center gap-14 px-6 py-10 tablet:grid-cols-1 tablet:gap-8 phone:px-4">
        <section aria-labelledby="login-title" className="enter max-w-[380px] tablet:max-w-none">
          <Link
            to="/"
            className="mb-10 inline-flex items-center gap-2 text-sm text-muted transition-colors hover:text-ink"
          >
            <ArrowLeft size={16} aria-hidden /> О сервисе
          </Link>
          <Logo className="mb-8 flex" />
          <h1 id="login-title" className="text-3xl">
            Вход
          </h1>
          <p className="mt-1.5 text-md text-muted">Цифровой паспорт КРС · ТОО «Якорь-СК»</p>
          <form onSubmit={submit} className="mt-8 flex flex-col gap-4" noValidate>
            <Field label="Логин">
              {(id) => (
                <Input
                  id={id}
                  autoComplete="username"
                  autoCapitalize="none"
                  value={form.login}
                  onChange={(e) => setForm({ ...form, login: e.target.value })}
                  invalid={!!error && !form.login}
                />
              )}
            </Field>
            <Field label="Пароль">
              {(id) => (
                <Input
                  id={id}
                  type="password"
                  autoComplete="current-password"
                  value={form.password}
                  onChange={(e) => setForm({ ...form, password: e.target.value })}
                  invalid={!!error && !form.password}
                />
              )}
            </Field>
            {error && (
              <p role="alert" className="enter-fade rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
                {error}
              </p>
            )}
            <Button type="submit" variant="primary" size="lg" pending={pending === 'form'} className="mt-2">
              {pending === 'form' ? 'Входим…' : 'Войти'}
            </Button>
          </form>
        </section>

        <section
          aria-labelledby="demo-title"
          className="enter card relative"
          style={{ '--i': 2 } as React.CSSProperties}
        >
          <OrnamentBand className="text-gold" opacity={0.45} height={14} />
          <div className="px-6 pb-4 pt-5">
            <span className="inline-flex items-center gap-2 rounded-full bg-gold-soft px-3 py-1 text-sm font-medium text-gold-ink">
              Для жюри
            </span>
            <h2 id="demo-title" className="mt-3 text-xl">
              Демо-доступ в один клик
            </h2>
            <p className="mt-1 text-md text-muted">
              Каждая роль видит и вносит данные в пределах своей работы. Все данные — из файла заказчика.
            </p>
          </div>
          <ul className="space-y-1 px-3 pb-3">
            {(demo.data ?? []).map((a, i) => {
              const Icon = ROLE_ICON[a.role]
              return (
                <li key={a.login} className="enter" style={{ '--i': i + 3 } as React.CSSProperties}>
                  <button
                    onClick={() => enter(a.login, a.password, a.login)}
                    disabled={!!pending}
                    aria-label={`Войти как ${ROLE_TITLE[a.role].toLowerCase()}`}
                    className="group flex w-full items-center gap-4 rounded-lg border border-transparent px-3 py-3 text-left transition-[background-color,border-color,transform] duration-200 hover:border-border hover:bg-raised active:scale-[0.99] disabled:opacity-60"
                  >
                    <span className="grid h-11 w-11 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent transition-transform duration-300 group-hover:scale-105">
                      <Icon size={20} aria-hidden />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-md font-medium">{ROLE_TITLE[a.role]}</span>
                      <span className="block text-sm text-muted">{WHAT_YOU_SEE[a.role]}</span>
                      <span className="mt-0.5 block font-mono text-xs text-faint">
                        {a.login} / {a.password}
                      </span>
                    </span>
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-sunken text-muted transition-[background-color,color,transform] duration-200 group-hover:translate-x-0.5 group-hover:bg-accent group-hover:text-white">
                      {pending === a.login ? (
                        <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
                      ) : (
                        <ArrowRight size={16} aria-hidden />
                      )}
                    </span>
                  </button>
                </li>
              )
            })}
            {demo.isPending && <li className="px-3 py-4 text-sm text-muted">Загружаем учётные записи…</li>}
            {demo.isError && (
              <li className="px-3 py-4 text-sm text-muted">
                Демо-доступ недоступен — войдите своим логином.
              </li>
            )}
          </ul>
        </section>
      </div>
    </div>
  )
}
