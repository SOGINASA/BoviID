import { useHealth } from '@/api/queries'
import { Empty, ErrorState, Section, Skeleton, SourceNote } from '@/ui/States'
import { Table, Td, Th, THead, Tr } from '@/ui/Table'
import { Tag } from '@/ui/Tag'
import { date, num, sourceRef } from '@/lib/format'

export function HealthTab({ id }: { id: string }) {
  const q = useHealth(id)
  if (q.isPending) return <Skeleton className="h-64 w-full" />
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  const { treatments, procedures } = q.data
  const tests = procedures.filter((p) => p.kind === 'test')
  const vacc = procedures.filter((p) => p.kind === 'vaccination')

  return (
    <div className="space-y-6">
      <Section title="Лечение" aside={<span className="text-sm text-muted">{num(treatments.length)}</span>}>
        {treatments.length ? (
          <Table>
            <THead sticky={false}>
              <tr>
                <Th>Дата</Th>
                <Th>Диагноз</Th>
                <Th>Препарат</Th>
                <Th numeric>Курс</Th>
                <Th>Молоко можно сдавать с</Th>
                <Th>Ветврач</Th>
                <Th>Источник</Th>
              </tr>
            </THead>
            <tbody>
              {treatments.map((t) => (
                <Tr key={t.id}>
                  <Td>{date(t.date)}</Td>
                  <Td>{t.diagnosis_raw}</Td>
                  <Td>
                    {t.drug}
                    {(t.dose || t.route) && (
                      <div className="text-xs text-muted">{[t.dose, t.route].filter(Boolean).join(', ')}</div>
                    )}
                  </Td>
                  <Td numeric>{t.course_days ? `${t.course_days} дн.` : '—'}</Td>
                  <Td>
                    {t.milk_withdrawal_days ? (
                      <span>
                        {date(t.milk_ok_from)}{' '}
                        <span className="text-xs text-muted">ожидание {t.milk_withdrawal_days} дн.</span>
                      </span>
                    ) : (
                      <span className="text-faint">без ограничений</span>
                    )}
                  </Td>
                  <Td className="text-muted">{t.vet ?? '—'}</Td>
                  <Td>
                    <SourceNote>{sourceRef(t.source) ?? 'внесено в BoviID'}</SourceNote>
                    {t.match === 'inferred' && (
                      <div>
                        <SourceNote className="text-warning">привязано по кличке</SourceNote>
                      </div>
                    )}
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        ) : (
          <Empty>Лечений не было</Empty>
        )}
      </Section>

      <Section
        title="Исследования"
        aside={<span className="text-sm text-muted">туберкулёз, бруцеллёз, лейкоз</span>}
      >
        {tests.length ? (
          <Table>
            <THead sticky={false}>
              <tr>
                <Th>Дата</Th>
                <Th>Исследование</Th>
                <Th>Метод</Th>
                <Th>Результат</Th>
                <Th>Источник</Th>
              </tr>
            </THead>
            <tbody>
              {tests.map((p) => (
                <Tr key={p.id}>
                  <Td>{date(p.date)}</Td>
                  <Td>{p.procedure}</Td>
                  <Td className="text-muted">{p.product}</Td>
                  <Td>
                    {p.result === 'positive' ? (
                      <Tag tone="danger">положительно</Tag>
                    ) : p.result === 'negative' ? (
                      <Tag tone="ok">отр.</Tag>
                    ) : (
                      '—'
                    )}
                  </Td>
                  <Td>
                    <SourceNote>{sourceRef(p.source) ?? 'внесено в BoviID'}</SourceNote>
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        ) : (
          <Empty>Исследований не было</Empty>
        )}
      </Section>

      <Section title="Вакцинации">
        {vacc.length ? (
          <Table>
            <THead sticky={false}>
              <tr>
                <Th>Дата</Th>
                <Th>Вакцинация</Th>
                <Th>Препарат</Th>
                <Th>Серия</Th>
                <Th>Источник</Th>
              </tr>
            </THead>
            <tbody>
              {vacc.map((p) => (
                <Tr key={p.id}>
                  <Td>{date(p.date)}</Td>
                  <Td>{p.procedure}</Td>
                  <Td className="text-muted">{p.product}</Td>
                  <Td mono>{p.batch_no ?? '—'}</Td>
                  <Td>
                    <SourceNote>{sourceRef(p.source) ?? 'внесено в BoviID'}</SourceNote>
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        ) : (
          <Empty>Вакцинаций не было</Empty>
        )}
      </Section>
    </div>
  )
}
