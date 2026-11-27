import { useState, type FormEvent } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import { ApiError } from '@/api/client'
import { useDemoAccounts, useMe } from '@/api/queries'
import type { Role } from '@/api/types'
import { useLogin } from '@/app/auth'
import { Button } from '@/ui/Button'
import { Field, Input } from '@/ui/Field'
import { ROLE_TITLE } from '@/lib/format'

const WHAT_YOU_SEE: Record<Role, string> = {
  zootech: 'Реестр, осеменения и УЗИ, отёлы, импорт и разбор записей',
  vet: 'Лечение, ветмероприятия на группу, разбор ветжурнала',
  operator: 'Список «молоко не сдавать», отёлы и переводы — без осеменений',
  manager: 'Картина стада, выбытие, пользователи и журнал изменений',
  admin: 'Служебная роль развёртывания',
}

export default function LoginPage() {
  const me = useMe()
  const loc = useLocation()
  const nav = useNavigate()
  const login = useLogin()
  const demo = useDemoAccounts()
  const [form, setForm] = useState({ login: '', password: '' })
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState<string | null>(null)
  const from = (loc.state as { from?: string } | null)?.from ?? '/'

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
    <div className="min-h-screen bg-bg">
      <div className="mx-auto grid min-h-screen max-w-[1080px] grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] items-center gap-16 px-6 py-10 tablet:grid-cols-1 tablet:gap-10 tablet:px-4">
        <section aria-labelledby="login-title" className="max-w-[360px] tablet:max-w-none">
          <div className="mb-8 flex items-center gap-2 text-lg font-semibold">
            <span aria-hidden className="grid h-7 w-7 place-items-center rounded-sm bg-accent font-mono text-xs font-medium text-white">
              B
            </span>
            BoviID
          </div>
          <h1 id="login-title" className="text-2xl">
            Вход
          </h1>
          <p className="mt-1 text-muted">Цифровой паспорт КРС · ТОО «Якорь-СК»</p>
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
              <p role="alert" className="text-sm text-danger">
                {error}
              </p>
            )}
            <Button type="submit" variant="primary" pending={pending === 'form'} className="mt-2">
              {pending === 'form' ? 'Входим…' : 'Войти'}
            </Button>
          </form>
        </section>

        <section aria-labelledby="demo-title" className="rounded border border-border bg-surface">
          <div className="border-b border-border px-5 py-4">
            <h2 id="demo-title" className="text-lg">
              Демо-доступ для жюри
            </h2>
            <p className="mt-0.5 text-sm text-muted">
              Каждая роль видит и вносит данные в пределах своей работы. Данные — из файла заказчика.
            </p>
          </div>
          <ul>
            {(demo.data ?? []).map((a) => (
              <li key={a.login} className="flex items-center gap-4 border-b border-border px-5 py-3 last:border-b-0 tablet:flex-wrap">
                <div className="min-w-0 flex-1">
                  <div className="font-medium">{ROLE_TITLE[a.role]}</div>
                  <div className="text-sm text-muted">{WHAT_YOU_SEE[a.role]}</div>
                  <div className="mt-1 font-mono text-xs text-faint">
                    {a.login} / {a.password}
                  </div>
                </div>
                <Button
                  variant="secondary"
                  pending={pending === a.login}
                  onClick={() => enter(a.login, a.password, a.login)}
                  aria-label={`Войти как ${ROLE_TITLE[a.role].toLowerCase()}`}
                >
                  {pending === a.login ? 'Входим…' : 'Войти'}
                </Button>
              </li>
            ))}
            {demo.isPending && <li className="px-5 py-4 text-sm text-muted">Загружаем учётные записи…</li>}
            {demo.isError && <li className="px-5 py-4 text-sm text-muted">Демо-доступ недоступен — войдите своим логином.</li>}
          </ul>
        </section>
      </div>
    </div>
  )
}
