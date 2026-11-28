import { useEffect, type ReactNode } from 'react'
import { useParams } from 'react-router-dom'
import { useCertificate, usePublicLink } from '@/api/queries'
import type { PedigreeNode } from '@/api/types'
import { useAuth } from '@/app/auth'
import { Button } from '@/ui/Button'
import { ErrorState } from '@/ui/States'
import { age, date, dateTime, EASE_TITLE, inv, num, ORIGIN_TITLE, sexTitle, STATUS_TITLE } from '@/lib/format'
import { QrSvg, verifyUrl } from './QrBlock'

const th = 'border-b border-black py-1 pr-3 text-left text-[9pt] font-medium'
const td = 'border-b border-[#bbb] py-1 pr-3 align-top text-[10pt]'

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="avoid-break mt-5">
      <h2 className="mb-1.5 border-b-2 border-black pb-0.5 text-[11pt] font-semibold uppercase tracking-wide">
        {title}
      </h2>
      {children}
    </section>
  )
}

function KV({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[210px_1fr] gap-x-4 gap-y-0.5 text-[10pt]">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-[#444]">{k}</dt>
          <dd>{v ?? '—'}</dd>
        </div>
      ))}
    </dl>
  )
}

const who = (n: PedigreeNode | null | undefined) =>
  n?.animal
    ? [n.animal.inzh ?? `инв. № ${inv(n.animal.inv)}`, n.animal.name, n.animal.breed]
        .filter(Boolean)
        .join(' · ')
    : n?.bull
      ? `${n.bull.name}, ${n.bull.code} (${n.bull.breed}; ${n.bull.supplier}, ${n.bull.country})`
      : 'нет данных'

/** «Выписка из цифрового паспорта животного» — internal farm document, A4. */
export default function PrintPage() {
  const { id = '' } = useParams()
  const { me } = useAuth()
  const q = useCertificate(id)
  const { issue } = usePublicLink(id)
  const c = q.data

  useEffect(() => {
    if (c) document.title = `Выписка · ${inv(c.animal.inv)} ${c.animal.name ?? ''}`.trim()
  }, [c])

  if (q.error)
    return (
      <div className="p-6">
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      </div>
    )
  if (!c) return <div className="p-6 text-muted">Формируем выписку…</div>
  const a = c.animal
  const leuk = c.tests.find((t) => t.code === 'leukosis' && t.result === 'positive')

  return (
    <div className="bg-[#e9e6df] py-8 print:bg-white print:py-0">
      <div className="no-print mx-auto mb-4 flex max-w-[210mm] items-center justify-between gap-4 px-2">
        <span className="text-sm text-muted">
          Предпросмотр · A4 · в диалоге печати можно выбрать «Сохранить как PDF»
        </span>
        <div className="flex gap-2">
          {!c.public_token && (
            <Button pending={issue.isPending} onClick={() => issue.mutate()}>
              Добавить QR для проверки
            </Button>
          )}
          <Button variant="primary" onClick={() => window.print()}>
            Печать
          </Button>
        </div>
      </div>

      <article className="mx-auto min-h-[297mm] w-[210mm] max-w-full bg-white px-[14mm] py-[12mm] font-sans text-black shadow-pop print:min-h-0 print:w-auto print:p-0 print:shadow-none">
        <header className="flex items-start justify-between gap-6 border-b-2 border-black pb-3">
          <div>
            <div className="text-[9pt] uppercase tracking-wide">
              ТОО «Якорь-СК» · Северо-Казахстанская область
            </div>
            <h1 className="mt-1 text-[16pt] font-semibold leading-tight">
              Выписка из цифрового паспорта животного
            </h1>
            <div className="mt-1 text-[10pt]">
              Сформирована {dateTime(c.generated_at)} · данные на {date(me.as_of_date)}
            </div>
          </div>
          {c.public_token && (
            <div className="flex flex-col items-center">
              <QrSvg text={verifyUrl(c.public_token)} size={88} />
              <span className="mt-0.5 text-[7pt]">проверка подлинности</span>
            </div>
          )}
        </header>

        {(leuk || a.state.milk_withhold) && (
          <div className="mt-3 border-2 border-black px-3 py-1.5 text-[10pt] font-semibold">
            {leuk && <div>ВНИМАНИЕ: лейкоз — положительный результат ({date(leuk.date)})</div>}
            {a.state.milk_withhold && (
              <div>
                Молоко не сдавать до {date(a.state.milk_withhold.until)} ({a.state.milk_withhold.drug})
              </div>
            )}
          </div>
        )}

        <Block title="Идентификация">
          <KV
            rows={[
              [
                'Инвентарный номер',
                <span className="font-mono text-[12pt] font-semibold">{inv(a.inv)}</span>,
              ],
              ['ИНЖ', <span className="font-mono">{a.inzh ?? 'не присвоен'}</span>],
              ['Кличка', a.name],
              ['Пол', sexTitle(a.sex, a.state.lactation_no > 0)],
              ['Порода', a.breed],
              [
                'Дата рождения',
                a.birth_date ? `${date(a.birth_date)} (${age(a.birth_date, me.as_of_date)})` : '—',
              ],
              [
                'Происхождение',
                a.origin === 'own'
                  ? ORIGIN_TITLE.own
                  : `${a.origin === 'import' ? 'импорт' : 'покупка'}${a.origin_country ? `, ${a.origin_country}` : ''}${a.foreign_id ? ` · ${a.foreign_id}` : ''}`,
              ],
              ['Статус', `${STATUS_TITLE[a.status]}${a.state.group ? `, группа «${a.state.group}»` : ''}`],
            ]}
          />
        </Block>

        <Block title="Происхождение (2 поколения)">
          <KV
            rows={[
              ['Мать', who(a.pedigree.dam)],
              ['  Мать матери', who(a.pedigree.dam?.dam)],
              ['  Отец матери', who(a.pedigree.dam?.sire)],
              ['Отец', who(a.pedigree.sire)],
            ]}
          />
        </Block>

        <Block title="Исследования">
          {c.tests.length ? (
            <table className="w-full border-collapse">
              <thead>
                <tr>
                  <th className={th}>Дата</th>
                  <th className={th}>Исследование</th>
                  <th className={th}>Метод</th>
                  <th className={th}>Результат</th>
                </tr>
              </thead>
              <tbody>
                {c.tests.slice(0, 12).map((t) => (
                  <tr key={t.id}>
                    <td className={`${td} whitespace-nowrap`}>{date(t.date)}</td>
                    <td className={td}>{t.procedure}</td>
                    <td className={td}>{t.product}</td>
                    <td className={`${td} ${t.result === 'positive' ? 'font-bold' : ''}`}>
                      {t.result === 'positive'
                        ? 'ПОЛОЖИТЕЛЬНО'
                        : t.result === 'negative'
                          ? 'отрицательно'
                          : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="text-[10pt]">Исследований не зарегистрировано.</p>
          )}
        </Block>

        <Block title="Вакцинации">
          {c.vaccinations.length ? (
            <table className="w-full border-collapse">
              <thead>
                <tr>
                  <th className={th}>Дата</th>
                  <th className={th}>Вакцинация</th>
                  <th className={th}>Препарат</th>
                  <th className={th}>Серия</th>
                </tr>
              </thead>
              <tbody>
                {c.vaccinations.slice(0, 12).map((t) => (
                  <tr key={t.id}>
                    <td className={`${td} whitespace-nowrap`}>{date(t.date)}</td>
                    <td className={td}>{t.procedure}</td>
                    <td className={td}>{t.product}</td>
                    <td className={`${td} whitespace-nowrap font-mono`}>{t.batch_no ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="text-[10pt]">Вакцинаций не зарегистрировано.</p>
          )}
        </Block>

        <Block title="Заболевания за 12 месяцев">
          {c.diseases_12m.length ? (
            <table className="w-full border-collapse">
              <thead>
                <tr>
                  <th className={th}>Дата</th>
                  <th className={th}>Диагноз</th>
                  <th className={th}>Лечение</th>
                  <th className={th}>Ветврач</th>
                </tr>
              </thead>
              <tbody>
                {c.diseases_12m.map((t) => (
                  <tr key={t.id}>
                    <td className={`${td} whitespace-nowrap`}>{date(t.date)}</td>
                    <td className={td}>{t.diagnosis_raw}</td>
                    <td className={td}>
                      {t.drug}
                      {t.course_days ? `, ${t.course_days} дн.` : ''}
                    </td>
                    <td className={td}>{t.vet ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="text-[10pt]">Заболеваний не зарегистрировано.</p>
          )}
        </Block>

        {c.calvings.length > 0 && (
          <Block title="Отёлы">
            <table className="w-full border-collapse">
              <thead>
                <tr>
                  <th className={th}>Дата</th>
                  <th className={th}>Лактация</th>
                  <th className={th}>Ход</th>
                  <th className={th}>Телёнок</th>
                </tr>
              </thead>
              <tbody>
                {c.calvings.map((k) => (
                  <tr key={k.id}>
                    <td className={`${td} whitespace-nowrap`}>{date(k.date)}</td>
                    <td className={td}>{k.lactation_no}</td>
                    <td className={td}>{EASE_TITLE[k.ease]}</td>
                    <td className={td}>
                      {k.calves[0]?.alive
                        ? `${k.calves[0].sex === 'female' ? 'тёлочка' : 'бычок'}${k.calves[0].weight_kg ? `, ${num(k.calves[0].weight_kg)} кг` : ''}`
                        : 'не выжил'}
                      {k.twins ? ' · двойня' : ''}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Block>
        )}

        <Block title="Продуктивность">
          <KV
            rows={[
              ['Лактаций', num(c.productivity.lactations)],
              [
                'Удой за 305 дн., средний',
                c.productivity.avg_305 != null ? `${num(c.productivity.avg_305)} кг` : '—',
              ],
              [
                'Удой за 305 дн., последняя',
                c.productivity.last_305 != null ? `${num(c.productivity.last_305)} кг` : '—',
              ],
            ]}
          />
        </Block>

        <footer className="avoid-break mt-10 grid grid-cols-2 gap-10 text-[10pt]">
          <div>Ветврач ______________________</div>
          <div>Подпись ______________________</div>
          <p className="col-span-2 text-[8pt] text-[#444]">
            Внутренняя справка комплекса, сформирована по данным цифрового паспорта BoviID. Не является
            ветеринарным сопроводительным документом.
          </p>
        </footer>
      </article>
    </div>
  )
}
