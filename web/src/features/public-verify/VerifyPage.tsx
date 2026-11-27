import { useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { api, ApiError } from '@/api/client'
import type { PublicVerify } from '@/api/types'
import { Skeleton } from '@/ui/States'
import { Tag } from '@/ui/Tag'
import { date, dateTime, inv, STATUS_TITLE } from '@/lib/format'

/** Public page behind the QR: limited data for a buyer / inspector. No login. */
export default function VerifyPage() {
  const { token = '' } = useParams()
  const q = useQuery({
    queryKey: ['verify', token],
    queryFn: () => api.get<PublicVerify>(`/public/verify/${token}`),
    retry: false,
  })
  const d = q.data

  return (
    <div className="min-h-screen bg-bg px-4 py-8">
      <main className="mx-auto max-w-[640px]">
        <div className="mb-6 flex items-center gap-2 text-base font-semibold">
          <span
            aria-hidden
            className="grid h-6 w-6 place-items-center rounded-sm bg-accent font-mono text-xs text-white"
          >
            B
          </span>
          BoviID · проверка паспорта животного
        </div>
        {q.isPending && <Skeleton className="h-64 w-full" />}
        {q.error && (
          <div role="alert" className="card p-5">
            <h1 className="text-xl">Паспорт не найден</h1>
            <p className="mt-2 text-muted">
              {q.error instanceof ApiError ? q.error.message : 'Не удалось проверить ссылку.'} Уточните у
              продавца актуальный QR-код.
            </p>
          </div>
        )}
        {d && (
          <article className="card">
            <header className="border-b border-border px-5 py-4">
              <div className="text-sm text-muted">ИНЖ</div>
              <h1 className="font-mono text-2xl font-medium">{d.inzh ?? 'не присвоен'}</h1>
              <div className="mt-2 flex flex-wrap gap-2">
                <Tag tone={d.status === 'in_herd' ? 'accent' : 'neutral'}>{STATUS_TITLE[d.status]}</Tag>
                <Tag>инв. № {inv(d.inv)}</Tag>
              </div>
            </header>
            <dl className="grid grid-cols-[140px_1fr] gap-x-4 gap-y-2 px-5 py-4 text-base">
              <dt className="text-muted">Пол</dt>
              <dd>{d.sex === 'female' ? 'женский' : 'мужской'}</dd>
              <dt className="text-muted">Порода</dt>
              <dd>{d.breed ?? '—'}</dd>
              <dt className="text-muted">Дата рождения</dt>
              <dd>{date(d.birth_date)}</dd>
              <dt className="text-muted">Мать</dt>
              <dd className="font-mono text-sm">{d.dam ?? '—'}</dd>
              <dt className="text-muted">Отец</dt>
              <dd>{d.sire ?? '—'}</dd>
            </dl>
            <section className="border-t border-border">
              <h2 className="px-5 pt-4 text-lg">Исследования и вакцинации за 12 месяцев</h2>
              {d.procedures_12m.length ? (
                <ul className="mt-2">
                  {d.procedures_12m.map((p, i) => (
                    <li
                      key={i}
                      className="grid grid-cols-[96px_1fr_auto] gap-x-3 border-t border-border px-5 py-2 text-base"
                    >
                      <span className="font-mono text-sm text-muted">{date(p.date)}</span>
                      <span>
                        {p.procedure}
                        {p.batch_no && (
                          <span className="ml-2 font-mono text-xs text-muted">серия {p.batch_no}</span>
                        )}
                      </span>
                      <span>
                        {p.result === 'positive' ? (
                          <Tag tone="danger">положительно</Tag>
                        ) : p.result === 'negative' ? (
                          <Tag tone="ok">отр.</Tag>
                        ) : null}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="px-5 py-3 text-muted">За последние 12 месяцев записей нет.</p>
              )}
            </section>
            <footer className="border-t border-border px-5 py-3 text-xs text-faint">
              Данные сформированы {dateTime(d.generated_at)} из цифрового паспорта ТОО «Якорь-СК». Сведения о
              лечении и внутренние данные не раскрываются.
            </footer>
          </article>
        )}
      </main>
    </div>
  )
}
